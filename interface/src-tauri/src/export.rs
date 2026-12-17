//! # Módulo Export - Exportação multi-formato de conteúdo adaptado
//!
//! Responsável por transformar o conteúdo adaptado pela IA em arquivos
//! persistentes no disco. Suporta TXT, HTML, Markdown e DOCX nativo.

use std::fs;
use std::path::Path;

/// Extensões válidas por formato de exportação.
/// Garante que o arquivo exportado tenha a extensão correta,
/// prevenindo gravação em locais arbitrários do disco.
const VALID_EXTENSIONS: &[(&str, &[&str])] = &[
    ("txt", &["txt"]),
    ("html", &["html", "htm"]),
    ("md", &["md"]),
    ("docx", &["docx"]),
    ("pdf", &["pdf"]),
];

/// Valida o caminho de destino da exportação por segurança.
///
/// Rejeita caminhos que:
/// - Não possuem extensão de arquivo
/// - Possuem extensão incompatível com o formato solicitado
///
/// Isso previne ataques onde o frontend poderia enviar um caminho
/// arbitrário para sobrescrever arquivos do sistema.
fn validate_export_path(path: &str, format: &str) -> Result<(), String> {
    let path_obj = Path::new(path);

    // Verifica se o diretório pai existe (canonicalize precisa de um path existente)
    if let Some(parent) = path_obj.parent() {
        if parent.to_str().map(|s| !s.is_empty()).unwrap_or(false) {
            let canonical_parent = std::fs::canonicalize(parent)
                .map_err(|_| "Diretório de destino inválido ou inexistente.".to_string())?;

            let canon_str = canonical_parent.to_string_lossy().to_lowercase();
            let normalized_canon = canon_str.strip_prefix(r"\\?\").unwrap_or(&canon_str);

            // Deny-list: bloqueia diretórios de sistema conhecidos
            let blocked = [
                "\\windows\\",
                "\\system32",
                "\\syswow64",
                "\\program files",
                "\\program files (x86)",
                "\\programdata",
                "/etc/",
                "/usr/",
                "/bin/",
                "/sbin/",
                "/var/",
            ];
            if blocked.iter().any(|b| normalized_canon.contains(b)) {
                return Err("Não é permitido exportar para diretórios de sistema.".to_string());
            }

            // Bloqueia raiz de volume (ex: "C:\" direto, mesmo após strip de "\\?\")
            #[cfg(target_os = "windows")]
            if normalized_canon.len() <= 3 && normalized_canon.ends_with('\\') {
                return Err("Não é permitido exportar diretamente na raiz do disco.".to_string());
            }

            // Allow-list: se possível, verifica se está no perfil do usuário
            if let Ok(user_profile) =
                std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME"))
            {
                let user_lower = user_profile.to_lowercase();
                if !normalized_canon.starts_with(&user_lower) {
                    log::warn!(
                        "[PBL] Export fora do perfil do usuário: {} (permitido, mas logado)",
                        normalized_canon
                    );
                }
            }
        }
    }

    // Valida extensão vs formato solicitado
    let ext = path_obj
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase());

    let valid = VALID_EXTENSIONS
        .iter()
        .find(|(f, _)| *f == format)
        .map(|(_, exts)| {
            ext.as_ref()
                .map(|e| exts.contains(&e.as_str()))
                .unwrap_or(false)
        })
        .unwrap_or(false);

    if !valid {
        return Err(format!(
            "Extensão do arquivo incompatível com o formato '{}'. Verifique o caminho de destino.",
            format
        ));
    }

    Ok(())
}

/// Exporta conteúdo adaptado para um arquivo no disco.
///
/// Suporta múltiplos formatos de saída para atender diferentes necessidades
/// pedagógicas:
/// - **txt/html/md**: gravação direta do conteúdo como texto
/// - **docx**: geração de documento Word nativo via `docx-rs`, com cada
///   linha do conteúdo convertida em um parágrafo separado
///
/// # Segurança
/// O caminho é validado para garantir que a extensão corresponde ao formato
/// solicitado, prevenindo gravação em locais arbitrários.
///
/// # Parâmetros
/// - `content`: texto a ser exportado
/// - `format`: formato de saída (`"txt"`, `"html"`, `"md"`, `"docx"`)
/// - `path`: caminho absoluto de destino no disco
///
/// # Erros
/// Retorna `Err` se o formato não for suportado, a extensão for inválida
/// ou se a gravação falhar.
#[tauri::command]
pub async fn export_file(content: String, format: String, path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || export_file_sync(&content, &format, &path))
        .await
        .map_err(|e| format!("Erro interno ao exportar arquivo: {e}"))?
}

/// Lógica síncrona de exportação — executada em thread separada via `spawn_blocking`
/// para não bloquear o loop IPC durante geração de PDF/DOCX.
fn export_file_sync(content: &str, format: &str, path: &str) -> Result<(), String> {
    validate_export_path(path, format)?;

    match format {
        "txt" | "md" => fs::write(path, content).map_err(|e| {
            log::error!("[PBL] Erro ao exportar arquivo: {e}");
            "Não foi possível salvar o arquivo exportado".to_string()
        }),
        "html" => generate_html(content, path),
        "docx" => generate_docx(content, path),
        "pdf" => generate_pdf(content, path),
        _ => Err(format!(
            "Formato '{}' não suportado. Use: txt, html, md, docx ou pdf",
            format
        )),
    }
}

/// Verifica se um caractere Unicode é emoji, pictograma ou modificador de emoji
/// (não suportado em fontes de impressão como Liberation Sans e indesejado no texto escolar).
fn is_emoji_or_pictograph(c: char) -> bool {
    let cp = c as u32;
    matches!(
        cp,
        0xFE0E..=0xFE0F // Variation selectors
        | 0x200D        // Zero-width joiner
        | 0x20E3        // Combining enclosing keycap
        | 0x2300..=0x23FF // Misc technical (relógios, ampulhetas, etc.)
        | 0x2600..=0x27BF // Misc symbols & Dingbats
        | 0x2B00..=0x2BFF // Misc symbols and arrows decorativos
        | 0x1F000..=0x1FAFF // Emojis, pictogramas, símbolos suplementares
        | 0xE0020..=0xE007F // Tag characters
    )
}

/// Ênfase Markdown usa de 1 a 3 marcadores; sequências maiores são lacunas ("____") ou linhas.
const MAX_EMPHASIS_LENGTH: usize = 3;

fn is_boundary(c: Option<&char>) -> bool {
    c.is_none_or(|c| c.is_whitespace() || ".,;:!?()[]\"'“”".contains(*c))
}

/// Tamanho da sequência de `*` ou `_` no início do iterador; zero se não for ênfase.
fn marker_run<'a>(mut chars: impl Iterator<Item = &'a char>) -> (char, usize) {
    match chars.next() {
        Some(&m) if m == '*' || m == '_' => {
            let len = 1 + chars.take_while(|c| **c == m).count();
            (m, if len <= MAX_EMPHASIS_LENGTH { len } else { 0 })
        }
        _ => (' ', 0),
    }
}

/// Indica se a última ocorrência de `marker` abre uma ênfase ("*texto").
fn has_open_emphasis(chars: &[char], marker: (char, usize)) -> bool {
    let mut end = chars.len();
    while end > 0 {
        let c = chars[end - 1];
        if c != '*' && c != '_' {
            end -= 1;
            continue;
        }
        let len = chars[..end].iter().rev().take_while(|x| **x == c).count();
        let start = end - len;
        if (c, len) == marker {
            return is_boundary(start.checked_sub(1).map(|i| &chars[i]))
                && chars.get(end).is_some_and(|n| *n != ' ');
        }
        end = start;
    }
    false
}

/// Remove emojis/pictogramas e normaliza espaços extras deixados após a remoção.
///
/// O espaço que sobra de um emoji colado a um marcador ("*fim! 🕷️*" -> "*fim! *")
/// impediria o Markdown de aplicar a ênfase, por isso também é removido.
/// Manter em sincronia com `stripEmojis` em `packages/shared/src/export.ts`.
fn strip_emojis(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut filtered: Vec<char> = Vec::with_capacity(chars.len());
    let mut i = 0;
    while i < chars.len() {
        if !is_emoji_or_pictograph(chars[i]) {
            filtered.push(chars[i]);
            i += 1;
            continue;
        }
        let mut end = i;
        while end < chars.len() && (is_emoji_or_pictograph(chars[end]) || chars[end] == ' ') {
            end += 1;
        }
        let before = marker_run(filtered.iter().rev());
        let opens = before.1 > 0 && is_boundary(filtered.iter().rev().nth(before.1));
        let after = marker_run(chars[end..].iter());
        let closes = after.1 > 0 && is_boundary(chars.get(end + after.1));

        if opens && closes && before == after {
            // Ênfase que só continha emoji
            filtered.truncate(filtered.len() - before.1);
            end += after.1;
        } else if closes && has_open_emphasis(&filtered, after) {
            while filtered.last() == Some(&' ') {
                filtered.pop();
            }
        } else if !opens && chars[i..end].contains(&' ') {
            filtered.push(' ');
        }
        i = end;
    }

    let mut out = String::with_capacity(text.len());
    let mut prev_space = false;
    for ch in filtered {
        if ch != ' ' || !prev_space {
            out.push(ch);
        }
        prev_space = ch == ' ';
    }
    out.trim().to_string()
}

/// Extrai o conteúdo dentro de `{...}` iniciando em `s` (que deve começar com `{`),
/// retornando `(conteúdo_interno, resto_após_fechamento)`.
fn extract_braced(s: &str) -> Option<(&str, &str)> {
    let bytes = s.as_bytes();
    if bytes.first() != Some(&b'{') {
        return None;
    }
    let mut depth = 0usize;
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'{' {
            depth += 1;
        } else if b == b'}' {
            depth -= 1;
            if depth == 0 {
                return Some((&s[1..idx], &s[idx + 1..]));
            }
        }
    }
    None
}

/// Converte expressões LaTeX comuns (`\text{}`, `\frac{}{}`, `\sqrt{}`, `\times`, `\div`, etc.)
/// em texto simples legível para documentos escolares.
fn convert_latex_expr(expr: &str) -> String {
    let mut s = expr.trim().to_string();

    // Remove delimitadores \left e \right e espaçadores
    for token in [
        "\\left", "\\right", "\\,", "\\;", "\\:", "\\!", "\\quad", "\\qquad",
    ] {
        s = s.replace(token, " ");
    }

    // Desembrulha comandos de texto: \text{...}, \mathrm{...}, \mathbf{...}, etc.
    for cmd in [
        "\\text",
        "\\mathrm",
        "\\mathbf",
        "\\textbf",
        "\\textit",
        "\\operatorname",
    ] {
        while let Some(pos) = s.find(cmd) {
            let after_cmd = &s[pos + cmd.len()..];
            let trimmed_after = after_cmd.trim_start();
            if let Some((inner, rest)) = extract_braced(trimmed_after) {
                let inner_owned = inner.to_string();
                let rest_owned = rest.to_string();
                s = format!("{}{}{}", &s[..pos], inner_owned, rest_owned);
            } else {
                break;
            }
        }
    }

    // Converte \frac{A}{B} → A / B (com suporte recursivo)
    while let Some(pos) = s.find("\\frac") {
        let after = s[pos + 5..].trim_start();
        if let Some((num, after_num)) = extract_braced(after) {
            let after_num_trimmed = after_num.trim_start();
            if let Some((den, rest)) = extract_braced(after_num_trimmed) {
                let num_clean = convert_latex_expr(num);
                let den_clean = convert_latex_expr(den);
                let rest_owned = rest.to_string();
                s = format!("{}{} / {}{}", &s[..pos], num_clean, den_clean, rest_owned);
                continue;
            }
        }
        break;
    }

    // Converte \sqrt{A} → √(A)
    while let Some(pos) = s.find("\\sqrt") {
        let after = s[pos + 5..].trim_start();
        if let Some((inner, rest)) = extract_braced(after) {
            let inner_clean = convert_latex_expr(inner);
            let rest_owned = rest.to_string();
            let formatted = if inner_clean.contains(' ') {
                format!("√({})", inner_clean)
            } else {
                format!("√{}", inner_clean)
            };
            s = format!("{}{}{}", &s[..pos], formatted, rest_owned);
            continue;
        }
        break;
    }

    // Símbolos matemáticos comuns
    let replacements = [
        ("\\times", "×"),
        ("\\div", "÷"),
        ("\\cdot", "·"),
        ("\\pm", "±"),
        ("\\leq", "≤"),
        ("\\le", "≤"),
        ("\\geq", "≥"),
        ("\\ge", "≥"),
        ("\\neq", "≠"),
        ("\\ne", "≠"),
        ("\\approx", "≈"),
        ("\\infty", "∞"),
        ("\\pi", "π"),
        ("\\rightarrow", "->"),
        ("\\to", "->"),
        ("\\%", "%"),
    ];
    for (from, to) in replacements {
        s = s.replace(from, to);
    }

    // Remove chaves residuais de agrupamento simples (ex: 10^{2} -> 10^2)
    s = s.replace(['{', '}'], "");

    // Colapsa espaços extras
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Converte blocos `$$...$$`, inline `$...$` (preservando moeda `R$ ...`) e comandos
/// LaTeX soltos em texto legível.
fn convert_latex_to_readable(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut remaining = text;

    // 1. Blocos $$...$$
    while let Some(start) = remaining.find("$$") {
        out.push_str(&remaining[..start]);
        let after = &remaining[start + 2..];
        if let Some(end) = after.find("$$") {
            out.push_str(&convert_latex_expr(&after[..end]));
            remaining = &after[end + 2..];
        } else {
            out.push_str("$$");
            remaining = after;
        }
    }
    out.push_str(remaining);

    // 2. Inline $...$ (não confunde com valores monetários como R$ 200)
    let pass1 = out;
    let mut final_out = String::with_capacity(pass1.len());
    let mut rem = pass1.as_str();
    while let Some(start) = rem.find('$') {
        let before = &rem[..start];
        let is_currency_prefix = before.ends_with('R') || before.ends_with("US");
        if is_currency_prefix {
            final_out.push_str(&rem[..start + 1]);
            rem = &rem[start + 1..];
            continue;
        }
        let after = &rem[start + 1..];
        if let Some(end) = after.find('$') {
            let candidate = &after[..end];
            let looks_like_math = !candidate.is_empty()
                && !candidate.starts_with(' ')
                && !candidate.ends_with(' ')
                && (candidate.contains('\\')
                    || candidate.contains('=')
                    || candidate.contains('^')
                    || candidate.contains('_'));
            if looks_like_math {
                final_out.push_str(before);
                final_out.push_str(&convert_latex_expr(candidate));
                rem = &after[end + 1..];
                continue;
            }
        }
        final_out.push_str(&rem[..start + 1]);
        rem = after;
    }
    final_out.push_str(rem);

    // 3. Comandos LaTeX que escaparam fora de $...$
    if final_out.contains("\\frac") || final_out.contains("\\text{") {
        return convert_latex_expr(&final_out);
    }

    final_out
}

/// Sanitiza texto para exportação limpa: converte LaTeX legível e remove emojis/espaços fantasmas.
fn clean_export_line(text: &str) -> String {
    let readable = convert_latex_to_readable(text);
    strip_emojis(&readable)
}

/// Remove marcadores inline de Markdown (`***`, `**`, `*`, `` ` ``) para texto limpo em títulos.
fn strip_inline_md(text: &str) -> String {
    let cleaned = clean_export_line(text);
    cleaned
        .replace("***", "")
        .replace("**", "")
        .replace('`', "")
        .trim()
        .to_string()
}

/// Detecta linhas do cabeçalho escolar preenchível (`Nome:`, `Professor(a):`, `Turma:`, `Data:`, `Nota:`).
fn is_exam_header_line(trimmed: &str) -> bool {
    let plain = strip_inline_md(trimmed);
    let lower = plain.to_ascii_lowercase();
    plain.contains("___")
        && (lower.starts_with("nome:")
            || lower.starts_with("professor")
            || lower.starts_with("turma:")
            || lower.starts_with("data:")
            || lower.starts_with("nota:")
            || lower.starts_with("valor:"))
}

/// Detecta se a primeira linha após o cabeçalho é um título implícito (sem `#`).
fn looks_like_implicit_title(trimmed: &str) -> bool {
    let plain = strip_inline_md(trimmed);
    if plain.is_empty() || plain.chars().count() > 95 {
        return false;
    }
    if trimmed.starts_with('#')
        || trimmed.starts_with('>')
        || trimmed.starts_with("- ")
        || trimmed.starts_with("* ")
        || trimmed.starts_with("+ ")
        || split_question_prefix(trimmed).is_some()
        || split_alternative_prefix(trimmed).is_some()
    {
        return false;
    }
    !matches!(plain.chars().last(), Some('.' | '?' | '!'))
}

/// Extrai prefixos de questão (`Questão 1.`, `**Questão 2:**`, `Exercício 3.`, `Pergunta 1.`)
/// retornando `(rótulo_limpo, enunciado_restante)` para destacar o rótulo em negrito.
fn split_question_prefix(trimmed: &str) -> Option<(String, String)> {
    let clean = clean_export_line(trimmed);
    let unbolded = clean.strip_prefix("**").unwrap_or(&clean);

    let lower = unbolded.to_lowercase();
    let keyword_len = [
        "questão ",
        "questao ",
        "exercício ",
        "exercicio ",
        "pergunta ",
        "atividade ",
    ]
    .iter()
    .find(|kw| lower.starts_with(**kw))
    .map(|kw| kw.len())?;

    let after_kw = &unbolded[keyword_len..];
    let digits_len = after_kw.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digits_len == 0 {
        return None;
    }

    let mut end_idx = keyword_len + digits_len;
    let rest_after_num = &unbolded[end_idx..];

    if let Some(ch) = rest_after_num.chars().next() {
        if matches!(ch, '.' | ':' | ')' | '-' | '—' | '–') {
            end_idx += ch.len_utf8();
        }
    }

    let mut label = unbolded[..end_idx].trim().to_string();
    let mut remainder = &unbolded[end_idx..];

    if clean.starts_with("**") {
        if let Some(after_close) = remainder.strip_prefix("**") {
            remainder = after_close;
        } else if let Some(after_punct) = remainder.trim_start().strip_prefix("**") {
            remainder = after_punct;
        }
    }

    if !label.ends_with('.') && !label.ends_with(':') && !label.ends_with(')') {
        label.push('.');
    }

    Some((label, remainder.trim_start().to_string()))
}

/// Extrai alternativas de múltipla escolha (`A) ...`, `**B)** ...`, `a) ...` até `e)`)
/// retornando `(letra_com_parentese, texto_da_alternativa)`.
fn split_alternative_prefix(trimmed: &str) -> Option<(String, String)> {
    let clean = clean_export_line(trimmed);
    let inner = clean.strip_prefix("**").unwrap_or(&clean);
    let mut chars = inner.chars();
    let letter = chars.next()?;
    let is_valid_letter = matches!(letter, 'A'..='E' | 'a'..='e');
    if !is_valid_letter || chars.next() != Some(')') {
        return None;
    }
    let after_paren = chars.as_str();
    let after_bold = if clean.starts_with("**") {
        after_paren.strip_prefix("**").unwrap_or(after_paren)
    } else {
        after_paren
    };
    if !after_bold.starts_with(' ') {
        return None;
    }
    Some((
        format!("{})", letter.to_ascii_uppercase()),
        after_bold.trim_start().to_string(),
    ))
}

/// Elemento `genpdf` customizado que desenha uma linha horizontal limpa de ponta a ponta.
struct HorizontalRule {
    color: genpdf::style::Color,
    height_mm: f64,
}

impl HorizontalRule {
    fn new(color: genpdf::style::Color, height_mm: f64) -> Self {
        Self { color, height_mm }
    }
}

impl genpdf::Element for HorizontalRule {
    fn render(
        &mut self,
        _context: &genpdf::Context,
        area: genpdf::render::Area<'_>,
        _style: genpdf::style::Style,
    ) -> Result<genpdf::RenderResult, genpdf::error::Error> {
        let size = area.size();
        let h = genpdf::Mm::from(self.height_mm);
        if size.height < h {
            return Ok(genpdf::RenderResult {
                size: genpdf::Size::new(0, 0),
                has_more: true,
            });
        }
        let y = genpdf::Mm::from(self.height_mm / 2.0);
        area.draw_line(
            vec![
                genpdf::Position::new(0, y),
                genpdf::Position::new(size.width, y),
            ],
            genpdf::style::Style::new().with_color(self.color),
        );
        Ok(genpdf::RenderResult {
            size: genpdf::Size::new(size.width, h),
            has_more: false,
        })
    }
}

/// Aplica formatação inline Markdown em uma string para HTML.
/// `**bold**` → `<strong>`, `*italic*` → `<em>`, `` `code` `` → texto limpo sem crases.
fn md_inline_to_html(text: &str) -> String {
    let out = clean_export_line(text);
    let mut result = String::new();
    let mut remaining = out.as_str();

    while !remaining.is_empty() {
        let next_tick = remaining.find('`');
        let next_star = remaining.find('*');

        match (next_tick, next_star) {
            (Some(tpos), Some(spos)) if tpos < spos => {
                result.push_str(&html_escape(&remaining[..tpos]));
                remaining = &remaining[tpos + 1..];
                if let Some(end) = remaining.find('`') {
                    result.push_str(&html_escape(&remaining[..end]));
                    remaining = &remaining[end + 1..];
                } else {
                    result.push('`');
                }
            }
            (Some(tpos), None) => {
                result.push_str(&html_escape(&remaining[..tpos]));
                remaining = &remaining[tpos + 1..];
                if let Some(end) = remaining.find('`') {
                    result.push_str(&html_escape(&remaining[..end]));
                    remaining = &remaining[end + 1..];
                } else {
                    result.push('`');
                }
            }
            (_, Some(_)) => {
                if let Some(pos) = remaining.find("***") {
                    if Some(pos) == next_star {
                        result.push_str(&html_escape(&remaining[..pos]));
                        remaining = &remaining[pos + 3..];
                        if let Some(end) = remaining.find("***") {
                            result.push_str("<strong><em>");
                            result.push_str(&html_escape(&remaining[..end]));
                            result.push_str("</em></strong>");
                            remaining = &remaining[end + 3..];
                        } else {
                            result.push_str("***");
                        }
                        continue;
                    }
                }
                if let Some(pos) = remaining.find("**") {
                    if Some(pos) == next_star {
                        result.push_str(&html_escape(&remaining[..pos]));
                        remaining = &remaining[pos + 2..];
                        if let Some(end) = remaining.find("**") {
                            result.push_str("<strong>");
                            result.push_str(&md_inline_to_html(&remaining[..end]));
                            result.push_str("</strong>");
                            remaining = &remaining[end + 2..];
                        } else {
                            result.push_str("**");
                        }
                        continue;
                    }
                }
                if let Some(pos) = next_star {
                    result.push_str(&html_escape(&remaining[..pos]));
                    remaining = &remaining[pos + 1..];
                    if let Some(end) = remaining.find('*') {
                        result.push_str("<em>");
                        result.push_str(&md_inline_to_html(&remaining[..end]));
                        result.push_str("</em>");
                        remaining = &remaining[end + 1..];
                    } else {
                        result.push('*');
                    }
                }
            }
            (None, None) => {
                result.push_str(&html_escape(remaining));
                break;
            }
        }
    }
    result
}

/// Escapa caracteres HTML especiais (incluindo aspas para segurança em atributos).
fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

/// Gera HTML formatado a partir do conteúdo Markdown.
fn generate_html(content: &str, path: &str) -> Result<(), String> {
    let mut body = String::new();
    let mut in_ul = false;
    let mut in_ol = false;

    for line in content.lines() {
        let trimmed = line.trim();

        // Fechar listas se a linha não é item
        let is_ul = trimmed.starts_with("- ")
            || trimmed.starts_with("+ ")
            || (trimmed.starts_with("* ") && !trimmed.starts_with("**"));
        let is_ol = trimmed
            .find(". ")
            .map(|p| !trimmed[..p].is_empty() && trimmed[..p].chars().all(|c| c.is_ascii_digit()))
            .unwrap_or(false);

        if !is_ul && in_ul {
            body.push_str("</ul>\n");
            in_ul = false;
        }
        if !is_ol && in_ol {
            body.push_str("</ol>\n");
            in_ol = false;
        }

        if trimmed.is_empty() {
            body.push_str("<br>\n");
        } else if trimmed == "---" || trimmed == "___" || trimmed == "***" {
            body.push_str("<hr>\n");
        } else if let Some(h) = trimmed.strip_prefix("###### ") {
            body.push_str(&format!("<h6>{}</h6>\n", md_inline_to_html(h)));
        } else if let Some(h) = trimmed.strip_prefix("##### ") {
            body.push_str(&format!("<h5>{}</h5>\n", md_inline_to_html(h)));
        } else if let Some(h) = trimmed.strip_prefix("#### ") {
            body.push_str(&format!("<h4>{}</h4>\n", md_inline_to_html(h)));
        } else if let Some(h) = trimmed.strip_prefix("### ") {
            body.push_str(&format!("<h3>{}</h3>\n", md_inline_to_html(h)));
        } else if let Some(h) = trimmed.strip_prefix("## ") {
            body.push_str(&format!("<h2>{}</h2>\n", md_inline_to_html(h)));
        } else if let Some(h) = trimmed.strip_prefix("# ") {
            body.push_str(&format!("<h1>{}</h1>\n", md_inline_to_html(h)));
        } else if let Some(q) = trimmed.strip_prefix("> ") {
            body.push_str(&format!(
                "<blockquote>{}</blockquote>\n",
                md_inline_to_html(q)
            ));
        } else if is_ul {
            if !in_ul {
                body.push_str("<ul>\n");
                in_ul = true;
            }
            let rest = trimmed[2..].trim();
            body.push_str(&format!("  <li>{}</li>\n", md_inline_to_html(rest)));
        } else if is_ol {
            if !in_ol {
                body.push_str("<ol>\n");
                in_ol = true;
            }
            let dot_pos = trimmed.find(". ").unwrap();
            let rest = &trimmed[dot_pos + 2..];
            body.push_str(&format!("  <li>{}</li>\n", md_inline_to_html(rest)));
        } else {
            body.push_str(&format!("<p>{}</p>\n", md_inline_to_html(trimmed)));
        }
    }

    if in_ul {
        body.push_str("</ul>\n");
    }
    if in_ol {
        body.push_str("</ol>\n");
    }

    let html = format!(
        r#"<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>PBL - Conteúdo Adaptado</title>
  <style>
    body {{ font-family: 'Liberation Sans', Arial, sans-serif; max-width: 800px; margin: 2rem auto; padding: 0 1.5rem; color: #222; line-height: 1.7; font-size: 14px; }}
    h1 {{ text-align: center; font-size: 1.4rem; margin: 1.5rem 0; border-bottom: 2px solid #333; padding-bottom: 0.5rem; }}
    h2 {{ font-size: 1.2rem; margin: 1.2rem 0 0.5rem; color: #333; }}
    h3 {{ font-size: 1.05rem; margin: 1rem 0 0.4rem; }}
    h4,h5,h6 {{ font-size: 1rem; margin: 0.8rem 0 0.3rem; }}
    hr {{ border: none; border-top: 1px solid #ccc; margin: 1.5rem 0; }}
    p {{ margin: 0.4rem 0; }}
    blockquote {{ border-left: 3px solid #888; margin: 0.8rem 0; padding: 0.5rem 1rem; color: #555; font-style: italic; background: #f8f8f8; }}
    ul, ol {{ margin: 0.5rem 0; padding-left: 2rem; }}
    li {{ margin: 0.2rem 0; }}
    strong {{ font-weight: bold; }}
    em {{ font-style: italic; }}
  </style>
</head>
<body>
{body}
</body>
</html>"#
    );

    fs::write(path, html).map_err(|e| {
        log::error!("[PBL] Erro ao exportar HTML: {e}");
        "Não foi possível salvar o arquivo HTML".to_string()
    })
}

/// Gera DOCX formatado a partir do conteúdo Markdown usando docx-rs.
fn generate_docx(content: &str, path: &str) -> Result<(), String> {
    use docx_rs::*;

    let mut doc = Docx::new();
    let mut seen_header = false;
    let mut header_closed = false;
    let mut seen_body_content = false;
    let mut seen_questions = false;
    let mut prev_was_alternative = false;

    let close_header_if_needed = |doc: Docx, seen_header: bool, header_closed: &mut bool| -> Docx {
        if seen_header && !*header_closed {
            *header_closed = true;
            return doc.add_paragraph(
                Paragraph::new()
                    .line_spacing(LineSpacing::new().before(60).after(180))
                    .add_run(
                        Run::new()
                            .add_text(
                                "────────────────────────────────────────────────────────────────",
                            )
                            .color("BBBBBB")
                            .size(16),
                    ),
            );
        }
        doc
    };

    for line in content.lines() {
        let trimmed = line.trim();
        let leading_spaces = line.len() - line.trim_start().len();

        if trimmed.is_empty() {
            continue;
        }

        if is_exam_header_line(trimmed) && !header_closed {
            seen_header = true;
            let para = build_docx_paragraph(trimmed)
                .line_spacing(LineSpacing::new().before(40).after(60).line(276));
            doc = doc.add_paragraph(para);
            continue;
        }

        doc = close_header_if_needed(doc, seen_header, &mut header_closed);

        if trimmed == "--- PAGE BREAK ---" {
            seen_header = false;
            header_closed = false;
            seen_body_content = false;
            seen_questions = false;
            prev_was_alternative = false;
            doc = doc.add_paragraph(Paragraph::new().page_break_before(true));
        } else if trimmed == "---" || trimmed == "___" || trimmed == "***" {
            prev_was_alternative = false;
            doc = doc.add_paragraph(
                Paragraph::new()
                    .line_spacing(LineSpacing::new().before(100).after(100))
                    .add_run(
                        Run::new()
                            .add_text(
                                "────────────────────────────────────────────────────────────────",
                            )
                            .color("CCCCCC")
                            .size(16),
                    ),
            );
        } else if let Some(h) = trimmed
            .strip_prefix("###### ")
            .or_else(|| trimmed.strip_prefix("##### "))
            .or_else(|| trimmed.strip_prefix("#### "))
        {
            seen_body_content = true;
            prev_was_alternative = false;
            let clean = strip_inline_md(h);
            doc = doc.add_paragraph(
                Paragraph::new()
                    .line_spacing(LineSpacing::new().before(160).after(80))
                    .add_run(Run::new().add_text(clean).bold().size(22)),
            );
        } else if let Some(h) = trimmed.strip_prefix("### ") {
            seen_body_content = true;
            prev_was_alternative = false;
            let clean = strip_inline_md(h);
            doc = doc.add_paragraph(
                Paragraph::new()
                    .line_spacing(LineSpacing::new().before(200).after(80))
                    .add_run(Run::new().add_text(clean).bold().size(24)),
            );
        } else if let Some(h) = trimmed.strip_prefix("## ") {
            seen_body_content = true;
            prev_was_alternative = false;
            let clean = strip_inline_md(h);
            doc = doc.add_paragraph(
                Paragraph::new()
                    .line_spacing(LineSpacing::new().before(240).after(100))
                    .add_run(Run::new().add_text(clean).bold().size(26)),
            );
        } else if let Some(h) = trimmed.strip_prefix("# ") {
            seen_body_content = true;
            prev_was_alternative = false;
            let clean = strip_inline_md(h);
            doc = doc.add_paragraph(
                Paragraph::new()
                    .align(AlignmentType::Center)
                    .line_spacing(LineSpacing::new().before(120).after(200))
                    .add_run(Run::new().add_text(clean).bold().size(30)),
            );
        } else if !seen_body_content && seen_header && looks_like_implicit_title(trimmed) {
            seen_body_content = true;
            prev_was_alternative = false;
            let clean = strip_inline_md(trimmed);
            doc = doc.add_paragraph(
                Paragraph::new()
                    .align(AlignmentType::Center)
                    .line_spacing(LineSpacing::new().before(80).after(200))
                    .add_run(Run::new().add_text(clean).bold().size(30)),
            );
        } else if let Some((q_label, q_rest)) = split_question_prefix(trimmed) {
            seen_body_content = true;
            seen_questions = true;
            prev_was_alternative = false;
            let merged = if q_rest.is_empty() {
                format!("**{q_label}**")
            } else {
                format!("**{q_label}** {q_rest}")
            };
            let para = build_docx_paragraph(&merged)
                .line_spacing(LineSpacing::new().before(240).after(100).line(276));
            doc = doc.add_paragraph(para);
        } else if let Some((alt_letter, alt_rest)) = split_alternative_prefix(trimmed) {
            seen_body_content = true;
            let before_sp = if prev_was_alternative { 40 } else { 80 };
            prev_was_alternative = true;
            let merged = format!("**{alt_letter}** {alt_rest}");
            let para = build_docx_paragraph(&merged)
                .indent(Some(420), None, None, None)
                .line_spacing(LineSpacing::new().before(before_sp).after(50).line(276));
            doc = doc.add_paragraph(para);
        } else if let Some(q) = trimmed.strip_prefix("> ") {
            seen_body_content = true;
            prev_was_alternative = false;
            let para = build_docx_paragraph_styled(q, true, Some("555555"), None)
                .indent(Some(720), None, None, None)
                .line_spacing(LineSpacing::new().before(100).after(120).line(276));
            doc = doc.add_paragraph(para);
        } else if let Some(rest) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("+ "))
            .or_else(|| {
                if trimmed.starts_with("* ") && !trimmed.starts_with("**") {
                    trimmed.strip_prefix("* ")
                } else {
                    None
                }
            })
        {
            seen_body_content = true;
            prev_was_alternative = false;
            let indent_twips = if leading_spaces >= 2 { 720 } else { 360 };
            let para = build_docx_paragraph_styled(rest, false, None, Some("• "))
                .indent(Some(indent_twips), None, None, None)
                .line_spacing(LineSpacing::new().before(40).after(60).line(276));
            doc = doc.add_paragraph(para);
        } else {
            let is_closing = seen_questions && prev_was_alternative;
            seen_body_content = true;
            prev_was_alternative = false;
            if is_closing {
                doc = doc.add_paragraph(
                    Paragraph::new()
                        .line_spacing(LineSpacing::new().before(200).after(80))
                        .add_run(
                            Run::new()
                                .add_text("────────────────────────────────────────────────────────────────")
                                .color("D0D0D0")
                                .size(14),
                        ),
                );
                let para = build_docx_paragraph_styled(trimmed, true, Some("555555"), None)
                    .line_spacing(LineSpacing::new().before(60).after(100).line(276));
                doc = doc.add_paragraph(para);
            } else {
                let para = build_docx_paragraph(trimmed)
                    .line_spacing(LineSpacing::new().before(60).after(140).line(276));
                doc = doc.add_paragraph(para);
            }
        }
    }

    let mut file = fs::File::create(path).map_err(|e| {
        log::error!("[PBL] Erro ao criar arquivo DOCX: {e}");
        "Não foi possível criar o arquivo DOCX".to_string()
    })?;
    doc.build().pack(&mut file).map_err(|e| {
        log::error!("[PBL] Erro ao gerar DOCX: {e}");
        "Erro ao gerar o documento DOCX".to_string()
    })?;
    Ok(())
}

/// Constrói um Paragraph DOCX com formatação inline (`**bold**`, `*italic*`, `` `code` ``)
/// e estilo base opcional (para citações e listas).
fn build_docx_paragraph_styled(
    line: &str,
    italic_base: bool,
    color: Option<&str>,
    prefix: Option<&str>,
) -> docx_rs::Paragraph {
    use docx_rs::*;

    let cleaned = clean_export_line(line);
    let make_run = |text: &str, bold: bool, italic: bool| -> Run {
        let mut r = Run::new().add_text(text);
        if bold {
            r = r.bold();
        }
        if italic || italic_base {
            r = r.italic();
        }
        if let Some(c) = color {
            r = r.color(c);
        }
        r
    };

    let mut para = Paragraph::new();
    if let Some(p) = prefix {
        para = para.add_run(make_run(p, false, false));
    }

    let mut remaining = cleaned.as_str();
    while !remaining.is_empty() {
        let next_tick = remaining.find('`');
        let next_star = remaining.find('*');

        match (next_tick, next_star) {
            (Some(tpos), Some(spos)) if tpos < spos => {
                if tpos > 0 {
                    para = para.add_run(make_run(&remaining[..tpos], false, false));
                }
                remaining = &remaining[tpos + 1..];
                if let Some(end) = remaining.find('`') {
                    para = para.add_run(make_run(&remaining[..end], false, false));
                    remaining = &remaining[end + 1..];
                } else {
                    para = para.add_run(make_run("`", false, false));
                }
            }
            (Some(tpos), None) => {
                if tpos > 0 {
                    para = para.add_run(make_run(&remaining[..tpos], false, false));
                }
                remaining = &remaining[tpos + 1..];
                if let Some(end) = remaining.find('`') {
                    para = para.add_run(make_run(&remaining[..end], false, false));
                    remaining = &remaining[end + 1..];
                } else {
                    para = para.add_run(make_run("`", false, false));
                }
            }
            (_, Some(spos)) => {
                if spos > 0 {
                    para = para.add_run(make_run(&remaining[..spos], false, false));
                }
                remaining = &remaining[spos..];
                let stars = remaining.bytes().take_while(|b| *b == b'*').count();
                remaining = &remaining[stars..];
                let closing = match stars {
                    n if n >= 3 => "***",
                    2 => "**",
                    _ => "*",
                };
                if let Some(end) = remaining.find(closing) {
                    let inner = &remaining[..end];
                    let is_bold = closing.len() >= 2;
                    let is_italic = closing.len() == 1 || closing.len() >= 3;
                    para = para.add_run(make_run(inner, is_bold, is_italic));
                    remaining = &remaining[end + closing.len()..];
                } else {
                    let lit: String = "*".repeat(stars);
                    para = para.add_run(make_run(&lit, false, false));
                }
            }
            (None, None) => {
                para = para.add_run(make_run(remaining, false, false));
                break;
            }
        }
    }

    para
}

/// Constrói um Paragraph DOCX com formatação inline (**bold**, *italic*, `code`).
fn build_docx_paragraph(line: &str) -> docx_rs::Paragraph {
    build_docx_paragraph_styled(line, false, None, None)
}

/// Gera PDF a partir do conteúdo usando a crate `genpdf`.
///
/// As fontes Liberation Sans são embutidas no binário via `include_bytes!()`.
/// O parser reconhece formatação markdown-like:
/// - `# Título` → heading grande e negrito
/// - `## Subtítulo` → heading médio e negrito
/// - `**texto**` → negrito
/// - `---` → separador horizontal
/// - Linhas em branco → espaçamento vertical
///
/// Converte uma linha de texto com formatação Markdown inline
/// (`**negrito**`, `*itálico*`, `***negrito+itálico***`) em um
/// `Paragraph` do genpdf com segmentos estilizados via `push_styled`.
///
/// Opera inteiramente com `&str` slicing (byte offsets) para
/// segurança com texto UTF-8 (caracteres acentuados do português).
/// Converte uma linha Markdown inline (`**negrito**`, `*itálico*`, `***ambos***`,
/// `` `código` ``) em um `Paragraph` do genpdf preservando um `base_style` (ex.: citação)
/// e prefixo/sufixo opcionais.
fn parse_md_line_with_style(
    line: &str,
    base_style: genpdf::style::Style,
    prefix: Option<&str>,
    suffix: Option<&str>,
) -> genpdf::elements::Paragraph {
    use genpdf::elements;

    let cleaned = clean_export_line(line);
    let mut p = elements::Paragraph::default();
    if let Some(pre) = prefix {
        p.push_styled(pre, base_style);
    }

    let mut remaining = cleaned.as_str();
    while !remaining.is_empty() {
        let next_tick = remaining.find('`');
        let next_star = remaining.find('*');

        match (next_tick, next_star) {
            (Some(tpos), Some(spos)) if tpos < spos => {
                if tpos > 0 {
                    p.push_styled(&remaining[..tpos], base_style);
                }
                remaining = &remaining[tpos + 1..];
                if let Some(end_pos) = remaining.find('`') {
                    p.push_styled(&remaining[..end_pos], base_style);
                    remaining = &remaining[end_pos + 1..];
                } else {
                    p.push_styled("`", base_style);
                }
            }
            (Some(tpos), None) => {
                if tpos > 0 {
                    p.push_styled(&remaining[..tpos], base_style);
                }
                remaining = &remaining[tpos + 1..];
                if let Some(end_pos) = remaining.find('`') {
                    p.push_styled(&remaining[..end_pos], base_style);
                    remaining = &remaining[end_pos + 1..];
                } else {
                    p.push_styled("`", base_style);
                }
            }
            (_, Some(star_pos)) => {
                if star_pos > 0 {
                    p.push_styled(&remaining[..star_pos], base_style);
                }
                remaining = &remaining[star_pos..];

                let stars = remaining.bytes().take_while(|b| *b == b'*').count();
                remaining = &remaining[stars..];

                let closing = match stars {
                    n if n >= 3 => "***",
                    2 => "**",
                    _ => "*",
                };

                if let Some(end_pos) = remaining.find(closing) {
                    let inner = &remaining[..end_pos];
                    // Limpa crases internas dentro de bold/italic
                    let inner_clean = inner.replace('`', "");
                    let st = match closing.len() {
                        3 => base_style.bold().italic(),
                        2 => base_style.bold(),
                        _ => base_style.italic(),
                    };
                    p.push_styled(inner_clean, st);
                    remaining = &remaining[end_pos + closing.len()..];
                } else {
                    let stars_str: String = "*".repeat(stars);
                    p.push_styled(stars_str, base_style);
                }
            }
            (None, None) => {
                p.push_styled(remaining, base_style);
                break;
            }
        }
    }

    if let Some(suf) = suffix {
        p.push_styled(suf, base_style);
    }

    p
}

#[cfg(test)]
fn parse_md_line(line: &str) -> genpdf::elements::Paragraph {
    parse_md_line_with_style(line, genpdf::style::Style::new(), None, None)
}

// ─── Fontes embutidas no binário (Liberation Sans, SIL OFL) ─────────────────
// Os bytes são referenciados como slices estáticos pelo compilador (zero-copy).
// Apenas a construção de FontData aloca (necessário pois genpdf não implementa Clone).
static FONT_REGULAR: &[u8] = include_bytes!("../fonts/LiberationSans-Regular.ttf");
static FONT_BOLD: &[u8] = include_bytes!("../fonts/LiberationSans-Bold.ttf");
static FONT_ITALIC: &[u8] = include_bytes!("../fonts/LiberationSans-Italic.ttf");
static FONT_BOLD_ITALIC: &[u8] = include_bytes!("../fonts/LiberationSans-BoldItalic.ttf");

fn generate_pdf(content: &str, path: &str) -> Result<(), String> {
    use genpdf::{elements, fonts, style, Alignment};

    let font_family = fonts::FontFamily {
        regular: fonts::FontData::new(FONT_REGULAR.to_vec(), None)
            .map_err(|e| format!("Erro ao carregar fonte regular: {e}"))?,
        bold: fonts::FontData::new(FONT_BOLD.to_vec(), None)
            .map_err(|e| format!("Erro ao carregar fonte bold: {e}"))?,
        italic: fonts::FontData::new(FONT_ITALIC.to_vec(), None)
            .map_err(|e| format!("Erro ao carregar fonte italic: {e}"))?,
        bold_italic: fonts::FontData::new(FONT_BOLD_ITALIC.to_vec(), None)
            .map_err(|e| format!("Erro ao carregar fonte bold-italic: {e}"))?,
    };

    let mut doc = genpdf::Document::new(font_family);
    doc.set_title("PBL - Conteúdo Adaptado");
    doc.set_minimal_conformance();
    doc.set_font_size(11);
    doc.set_line_spacing(1.28);

    // Margens A4 equilibradas (mm): topo 18, dir 20, baixo 18, esq 20
    let mut decorator = genpdf::SimplePageDecorator::new();
    decorator.set_margins(genpdf::Margins::trbl(18, 20, 18, 20));
    doc.set_page_decorator(decorator);

    // Paleta tipográfica limpa para impressão escolar
    let ink = style::Color::Rgb(28, 28, 26);
    let muted = style::Color::Rgb(85, 85, 80);
    let rule_strong = style::Color::Rgb(155, 155, 150);
    let rule_soft = style::Color::Rgb(205, 205, 200);

    let style_body = style::Style::new().with_color(ink);
    let style_h1 = style::Style::new()
        .bold()
        .with_font_size(15)
        .with_color(ink);
    let style_h2 = style::Style::new()
        .bold()
        .with_font_size(13)
        .with_color(ink);
    let style_h3 = style::Style::new()
        .bold()
        .with_font_size(11)
        .with_color(ink);
    let style_h4 = style::Style::new()
        .bold()
        .with_font_size(11)
        .with_color(muted);
    let style_quote = style::Style::new().italic().with_color(muted);
    let style_closing = style::Style::new().italic().with_color(muted);

    let mut seen_header = false;
    let mut header_closed = false;
    let mut seen_body_content = false;
    let mut seen_questions = false;
    let mut prev_was_alternative = false;

    let close_header_if_needed =
        |doc: &mut genpdf::Document, seen_header: bool, header_closed: &mut bool| {
            if seen_header && !*header_closed {
                *header_closed = true;
                doc.push(elements::PaddedElement::new(
                    HorizontalRule::new(rule_strong, 2.0),
                    genpdf::Margins::trbl(2, 0, 4, 0),
                ));
            }
        };

    for line in content.lines() {
        let trimmed = line.trim();
        let leading_spaces = line.len() - line.trim_start().len();

        // Ignora linhas em branco avulsas; o ritmo vertical vem das margens de cada bloco
        if trimmed.is_empty() {
            continue;
        }

        // ── Cabeçalho escolar (Nome / Professor / Turma · Data · Nota) ──
        if is_exam_header_line(trimmed) && !header_closed {
            seen_header = true;
            let p = parse_md_line_with_style(trimmed, style_body, None, None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(0, 0, 1.5, 0),
            ));
            continue;
        }

        close_header_if_needed(&mut doc, seen_header, &mut header_closed);

        // ── Page Break ──
        if trimmed == "--- PAGE BREAK ---" {
            seen_header = false;
            header_closed = false;
            seen_body_content = false;
            seen_questions = false;
            prev_was_alternative = false;
            doc.push(elements::PageBreak::new());
            continue;
        }

        // ── Separadores (---, ___, ***) → linha horizontal real ──
        if (trimmed == "---" || trimmed == "___" || trimmed == "***") && trimmed.len() >= 3 {
            prev_was_alternative = false;
            doc.push(elements::PaddedElement::new(
                HorizontalRule::new(rule_soft, 2.0),
                genpdf::Margins::trbl(3, 0, 3, 0),
            ));
            continue;
        }

        // ── Headings (#, ##, ###, ####, #####, ######) ──
        if trimmed.starts_with('#') {
            seen_body_content = true;
            prev_was_alternative = false;
            if let Some(heading) = trimmed
                .strip_prefix("###### ")
                .or_else(|| trimmed.strip_prefix("##### "))
                .or_else(|| trimmed.strip_prefix("#### "))
            {
                let mut p = elements::Paragraph::default();
                p.push_styled(strip_inline_md(heading), style_h4);
                doc.push(elements::PaddedElement::new(
                    p,
                    genpdf::Margins::trbl(3, 0, 1.5, 0),
                ));
            } else if let Some(heading) = trimmed.strip_prefix("### ") {
                let mut p = elements::Paragraph::default();
                p.push_styled(strip_inline_md(heading), style_h3);
                doc.push(elements::PaddedElement::new(
                    p,
                    genpdf::Margins::trbl(3.5, 0, 1.5, 0),
                ));
            } else if let Some(heading) = trimmed.strip_prefix("## ") {
                let mut p = elements::Paragraph::default();
                p.push_styled(strip_inline_md(heading), style_h2);
                doc.push(elements::PaddedElement::new(
                    p,
                    genpdf::Margins::trbl(4.5, 0, 2, 0),
                ));
            } else if let Some(heading) = trimmed.strip_prefix("# ") {
                let mut p = elements::Paragraph::default();
                p.push_styled(strip_inline_md(heading), style_h1);
                p.set_alignment(Alignment::Center);
                doc.push(elements::PaddedElement::new(
                    p,
                    genpdf::Margins::trbl(1.5, 0, 4, 0),
                ));
            }
            continue;
        }

        // ── Título implícito (primeira linha curta após o cabeçalho, mesmo sem `#`) ──
        if !seen_body_content && seen_header && looks_like_implicit_title(trimmed) {
            seen_body_content = true;
            prev_was_alternative = false;
            let mut p = elements::Paragraph::default();
            p.push_styled(strip_inline_md(trimmed), style_h1);
            p.set_alignment(Alignment::Center);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(1, 0, 4, 0),
            ));
            continue;
        }

        // ── Questão numerada por rótulo (`Questão 1.`, `Exercício 2.`, etc.) ──
        if let Some((q_label, q_rest)) = split_question_prefix(trimmed) {
            seen_body_content = true;
            seen_questions = true;
            prev_was_alternative = false;
            let merged = if q_rest.is_empty() {
                format!("**{q_label}**")
            } else {
                format!("**{q_label}** {q_rest}")
            };
            let p = parse_md_line_with_style(&merged, style_body, None, None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(4.5, 0, 1.5, 0),
            ));
            continue;
        }

        // ── Alternativas de múltipla escolha: A) B) C) D) E) ──
        if let Some((alt_letter, alt_rest)) = split_alternative_prefix(trimmed) {
            seen_body_content = true;
            let top_gap = if prev_was_alternative { 0.6 } else { 1.2 };
            prev_was_alternative = true;
            let merged = format!("**{alt_letter}** {alt_rest}");
            let p = parse_md_line_with_style(&merged, style_body, None, None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(top_gap, 0, 0.8, 7),
            ));
            continue;
        }

        // ── Blockquote (> texto) — com suporte completo a negrito/itálico/crases ──
        if let Some(quote_text) = trimmed.strip_prefix("> ") {
            seen_body_content = true;
            prev_was_alternative = false;
            let p = parse_md_line_with_style(
                quote_text,
                style_quote,
                Some("\u{201C}"),
                Some("\u{201D}"),
            );
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(2, 4, 2, 8),
            ));
            continue;
        }

        // ── Lista não-ordenada (- item, * item, + item) ──
        if let Some(rest) = trimmed
            .strip_prefix("- ")
            .or_else(|| trimmed.strip_prefix("+ "))
            .or_else(|| {
                if trimmed.starts_with("* ") && !trimmed.starts_with("**") {
                    trimmed.strip_prefix("* ")
                } else {
                    None
                }
            })
        {
            seen_body_content = true;
            prev_was_alternative = false;
            let indent_mm = if leading_spaces >= 2 { 12 } else { 6 };
            let p = parse_md_line_with_style(rest, style_body, Some("• "), None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(0.6, 0, 1.0, indent_mm),
            ));
            continue;
        }

        // ── Lista ordenada (1. item, 2. item, etc.) ──
        if let Some(dot_pos) = trimmed.find(". ") {
            let prefix = &trimmed[..dot_pos];
            if !prefix.is_empty() && prefix.chars().all(|c| c.is_ascii_digit()) {
                seen_body_content = true;
                seen_questions = true;
                prev_was_alternative = false;
                let rest = trimmed[dot_pos + 2..].trim_start();
                let merged = format!("**{prefix}.** {rest}");
                let p = parse_md_line_with_style(&merged, style_body, None, None);
                doc.push(elements::PaddedElement::new(
                    p,
                    genpdf::Margins::trbl(3.5, 0, 1.5, 3),
                ));
                continue;
            }
        }

        // ── Linha com indentação (4+ espaços ou tab) → preservar indentação ──
        if leading_spaces >= 4 {
            seen_body_content = true;
            prev_was_alternative = false;
            let indent_mm = ((leading_spaces / 4) * 8).min(40) as i32;
            let p = parse_md_line_with_style(trimmed, style_body, None, None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(0.5, 0, 1.2, indent_mm),
            ));
            continue;
        }

        // ── Parágrafo de encerramento após as questões ou parágrafo normal ──
        let is_closing = seen_questions && prev_was_alternative;
        seen_body_content = true;
        prev_was_alternative = false;

        if is_closing {
            doc.push(elements::PaddedElement::new(
                HorizontalRule::new(rule_soft, 2.0),
                genpdf::Margins::trbl(5, 0, 2.5, 0),
            ));
            let p = parse_md_line_with_style(trimmed, style_closing, None, None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(0, 0, 2, 0),
            ));
        } else {
            let p = parse_md_line_with_style(trimmed, style_body, None, None);
            doc.push(elements::PaddedElement::new(
                p,
                genpdf::Margins::trbl(0.5, 0, 3, 0),
            ));
        }
    }

    doc.render_to_file(path).map_err(|e| {
        log::error!("[PBL] Erro ao gerar PDF: {e}");
        format!("Erro ao gerar o documento PDF: {e}")
    })?;

    Ok(())
}

/// Mascara tokens e chaves de API que possam ter vazado em mensagens de erro gravadas no log.
fn redact_sensitive_logs(raw: &str) -> String {
    let prefixes = [
        "sk-ant-",
        "sk-",
        "AIza",
        "gsk_",
        "ghp_",
        "gho_",
        "ghs_",
        "github_pat_",
    ];

    let mut out = String::with_capacity(raw.len());
    let mut i = 0;
    let bytes = raw.as_bytes();

    while i < bytes.len() {
        // Caso Bearer <token>
        if raw[i..].starts_with("Bearer ") || raw[i..].starts_with("bearer ") {
            out.push_str(&raw[i..i + 7]);
            i += 7;
            let start = i;
            while i < bytes.len()
                && !bytes[i].is_ascii_whitespace()
                && !matches!(bytes[i], b'"' | b'\'' | b',' | b'}' | b')')
            {
                i += 1;
            }
            if i - start >= 8 {
                out.push_str("[REDACTED]");
            } else {
                out.push_str(&raw[start..i]);
            }
            continue;
        }

        // Prefixos conhecidos de API keys
        if let Some(prefix) = prefixes.iter().find(|p| raw[i..].starts_with(**p)) {
            let token_start = i + prefix.len();
            let mut token_end = token_start;
            while token_end < bytes.len()
                && (bytes[token_end].is_ascii_alphanumeric()
                    || matches!(bytes[token_end], b'-' | b'_'))
            {
                token_end += 1;
            }
            if token_end - token_start >= 10 {
                out.push_str("[REDACTED_KEY]");
                i = token_end;
                continue;
            }
        }

        // Avança um caractere UTF-8 completo
        let ch = raw[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }

    out
}

/// Comando para extrair os logs de erro da aplicação Tauri
/// Lê o arquivo PBL.log e retorna como string com credenciais mascaradas
#[tauri::command]
pub fn export_app_logs(app: tauri::AppHandle) -> Result<String, String> {
    use std::fs;
    use tauri::Manager;

    match app.path().app_log_dir() {
        Ok(log_dir) => {
            // No Tauri o log format da app padrão assume o nome do projeto + '.log'
            let log_file = log_dir.join("PBL.log");
            if log_file.exists() {
                fs::read_to_string(&log_file)
                    .map(|content| redact_sensitive_logs(&content))
                    .map_err(|e| format!("Erro ao ler o log: {}", e))
            } else {
                Err("Nenhum log de erro foi gerado ainda.".into())
            }
        }
        Err(_) => Err("Não foi possível acessar a pasta de logs do sistema.".into()),
    }
}

// ─── Testes unitários ───────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    // ── html_escape ──

    #[test]
    fn html_escape_escapa_ampersand() {
        assert_eq!(html_escape("a & b"), "a &amp; b");
    }

    #[test]
    fn html_escape_escapa_menor_e_maior() {
        assert_eq!(html_escape("<tag>"), "&lt;tag&gt;");
    }

    #[test]
    fn html_escape_string_sem_especiais_inalterada() {
        assert_eq!(html_escape("hello world"), "hello world");
    }

    #[test]
    fn html_escape_multiplos_caracteres() {
        assert_eq!(html_escape("a < b & c > d"), "a &lt; b &amp; c &gt; d");
    }

    // ── md_inline_to_html ──

    #[test]
    fn md_inline_converte_bold() {
        let out = md_inline_to_html("texto **negrito** fim");
        assert!(out.contains("<strong>negrito</strong>"), "got: {out}");
    }

    #[test]
    fn md_inline_converte_italic() {
        let out = md_inline_to_html("texto *itálico* fim");
        assert!(out.contains("<em>itálico</em>"), "got: {out}");
    }

    #[test]
    fn md_inline_sem_marcadores_retorna_texto() {
        let out = md_inline_to_html("texto simples");
        assert_eq!(out, "texto simples");
    }

    #[test]
    fn md_inline_asterisco_sem_fechamento() {
        // Asterisco sem fechar deve ser preservado literalmente
        let out = md_inline_to_html("texto *aberto");
        assert!(out.contains('*'), "got: {out}");
    }

    #[test]
    fn md_inline_escapa_html_no_conteudo() {
        let out = md_inline_to_html("a < b");
        assert!(out.contains("&lt;"), "got: {out}");
    }

    // ── generate_html via export_file_sync ──

    #[test]
    fn html_gerado_contem_heading_h1() {
        let dir = env::temp_dir().join("pbl_test_h1.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("# Título Principal", "html", &path);
        assert!(result.is_ok());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<h1>"), "got: {content}");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn html_gerado_contem_lista_nao_ordenada() {
        let dir = env::temp_dir().join("pbl_test_ul.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("- Item 1\n- Item 2\n- Item 3", "html", &path);
        assert!(result.is_ok());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<ul>"), "got: {content}");
        assert!(content.contains("<li>Item 1</li>"), "got: {content}");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn html_gerado_contem_blockquote() {
        let dir = env::temp_dir().join("pbl_test_quote.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("> Citação importante", "html", &path);
        assert!(result.is_ok());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<blockquote>"), "got: {content}");
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn html_gerado_contem_separador_hr() {
        let dir = env::temp_dir().join("pbl_test_hr.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("---", "html", &path);
        assert!(result.is_ok());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<hr>"), "got: {content}");
        let _ = std::fs::remove_file(&path);
    }

    // ── validate_export_path ──

    fn temp_path(name: &str) -> String {
        env::temp_dir().join(name).to_str().unwrap().to_string()
    }

    #[test]
    fn valida_extensao_txt_correta() {
        assert!(validate_export_path(&temp_path("teste.txt"), "txt").is_ok());
    }

    #[test]
    fn valida_extensao_html_com_htm() {
        assert!(validate_export_path(&temp_path("teste.htm"), "html").is_ok());
        assert!(validate_export_path(&temp_path("teste.html"), "html").is_ok());
    }

    #[test]
    fn valida_extensao_md_correta() {
        assert!(validate_export_path(&temp_path("teste.md"), "md").is_ok());
    }

    #[test]
    fn valida_extensao_docx_correta() {
        assert!(validate_export_path(&temp_path("teste.docx"), "docx").is_ok());
    }

    #[test]
    fn rejeita_extensao_incompativel() {
        let result = validate_export_path(&temp_path("teste.exe"), "txt");
        assert!(result.is_err());
    }

    #[test]
    fn rejeita_path_sem_extensao() {
        let result = validate_export_path(&temp_path("teste"), "txt");
        assert!(result.is_err());
    }

    #[test]
    fn valida_extensao_pdf_correta() {
        assert!(validate_export_path(&temp_path("teste.pdf"), "pdf").is_ok());
    }

    #[test]
    fn valida_extensao_case_insensitive() {
        assert!(validate_export_path(&temp_path("teste.TXT"), "txt").is_ok());
        assert!(validate_export_path(&temp_path("teste.DOCX"), "docx").is_ok());
    }

    #[test]
    fn rejeita_mismatch_formato_extensao() {
        // Formato txt mas extensão .docx
        assert!(validate_export_path(&temp_path("teste.docx"), "txt").is_err());
        // Formato docx mas extensão .txt
        assert!(validate_export_path(&temp_path("teste.txt"), "docx").is_err());
    }

    // ── export_file_sync ──

    #[test]
    fn exporta_txt_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_export_txt.txt");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("Conteúdo teste", "txt", &path);
        assert!(result.is_ok());
        let content = fs::read_to_string(&path).unwrap();
        assert_eq!(content, "Conteúdo teste");
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn exporta_md_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_export.md");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("# Título\nTexto", "md", &path);
        assert!(result.is_ok());
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("# Título"));
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn exporta_html_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_export.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("<h1>Olá</h1>", "html", &path);
        assert!(result.is_ok());
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn exporta_docx_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_export.docx");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("Linha 1\nLinha 2\nLinha 3", "docx", &path);
        assert!(result.is_ok());
        // Verifica que o arquivo existe e tem tamanho > 0
        let metadata = fs::metadata(&path).unwrap();
        assert!(metadata.len() > 0);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn rejeita_formato_nao_suportado() {
        let result = export_file_sync("teste", "xyz", &temp_path("teste.xyz"));
        assert!(result.is_err());
    }

    #[test]
    fn exporta_pdf_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_export.pdf");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync(
            "# Título\n\nTexto normal\n\n**Negrito**\n\n---\n\n## Subtítulo",
            "pdf",
            &path,
        );
        assert!(result.is_ok());
        let metadata = fs::metadata(&path).unwrap();
        assert!(metadata.len() > 0);
        let _ = fs::remove_file(&path);
    }

    // ── md_inline_to_html: bold+italic combinado ────────────────────────────

    #[test]
    fn md_inline_converte_bold_e_italic_combinado() {
        let out = md_inline_to_html("***negrito e itálico***");
        // *** é interpretado como bold (**) que envolve italic (*)
        assert!(out.contains("<strong>"), "got: {out}");
        assert!(out.contains("<em>"), "got: {out}");
    }

    // ── generate_html: headings hierárquicos ────────────────────────────────

    #[test]
    fn html_gerado_contem_headings_hierarquicos() {
        let dir = env::temp_dir().join("pbl_test_hierarchy.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync(
            "# H1\n## H2\n### H3\n#### H4\n##### H5\n###### H6",
            "html",
            &path,
        );
        assert!(result.is_ok());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<h1>H1</h1>"), "got: {content}");
        assert!(content.contains("<h2>H2</h2>"));
        assert!(content.contains("<h3>H3</h3>"));
        assert!(content.contains("<h4>H4</h4>"));
        assert!(content.contains("<h5>H5</h5>"));
        assert!(content.contains("<h6>H6</h6>"));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn html_gerado_contem_lista_ordenada() {
        let dir = env::temp_dir().join("pbl_test_ol.html");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("1. Primeiro\n2. Segundo", "html", &path);
        assert!(result.is_ok());
        let content = std::fs::read_to_string(&path).unwrap();
        assert!(content.contains("<ol>"), "got: {content}");
        assert!(content.contains("<li>Primeiro</li>"));
        let _ = std::fs::remove_file(&path);
    }

    // ── generate_docx: conteúdo com formatação ──────────────────────────────

    #[test]
    fn docx_gerado_com_heading_produz_arquivo_valido() {
        let dir = env::temp_dir().join("pbl_test_docx_h1.docx");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("# Título Centralizado\n\nTexto normal", "docx", &path);
        assert!(result.is_ok());
        let metadata = fs::metadata(&path).unwrap();
        assert!(
            metadata.len() > 100,
            "DOCX mínimo esperado >100 bytes, got: {}",
            metadata.len()
        );
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn docx_gerado_com_bold_produz_arquivo_valido() {
        let dir = env::temp_dir().join("pbl_test_docx_bold.docx");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("Texto com **negrito** e *itálico*", "docx", &path);
        assert!(result.is_ok());
        let metadata = fs::metadata(&path).unwrap();
        assert!(metadata.len() > 100);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn docx_gerado_com_quote_produz_arquivo_valido() {
        let dir = env::temp_dir().join("pbl_test_docx_quote.docx");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync("> Citação com formatação especial", "docx", &path);
        assert!(result.is_ok());
        let metadata = fs::metadata(&path).unwrap();
        assert!(metadata.len() > 100);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn docx_gerado_com_unicode_produz_arquivo_valido() {
        let dir = env::temp_dir().join("pbl_test_docx_unicode.docx");
        let path = dir.to_str().unwrap().to_string();
        let result = export_file_sync(
            "Conteúdo com acentuação: ação, coração, você",
            "docx",
            &path,
        );
        assert!(result.is_ok());
        let metadata = fs::metadata(&path).unwrap();
        assert!(metadata.len() > 100);
        let _ = fs::remove_file(&path);
    }

    // ── validate_export_path: segurança de diretórios ────────────────────────

    #[test]
    fn valida_rejeita_diretorio_sistema_windows() {
        #[cfg(target_os = "windows")]
        {
            let result = validate_export_path("C:\\Windows\\System32\\test.txt", "txt");
            assert!(result.is_err());
        }
    }

    #[test]
    fn valida_rejeita_program_files() {
        #[cfg(target_os = "windows")]
        {
            let result = validate_export_path("C:\\Program Files\\test.txt", "txt");
            assert!(result.is_err());
        }
    }

    #[test]
    fn valida_rejeita_raiz_do_disco_windows() {
        #[cfg(target_os = "windows")]
        {
            let result = validate_export_path("C:\\test.txt", "txt");
            assert!(result.is_err());
        }
    }

    #[test]
    fn html_escape_escapa_aspas() {
        assert_eq!(
            html_escape(r#"title="x" alt='y'"#),
            "title=&quot;x&quot; alt=&#39;y&#39;"
        );
    }

    #[test]
    fn redact_sensitive_logs_mascara_chaves_e_tokens() {
        let sample = "Auth failed Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret key=sk-proj-1234567890abcdef and AIzaSyA1234567890abcdef";
        let redacted = redact_sensitive_logs(sample);
        assert!(!redacted.contains("eyJhbGciOiJIUzI1NiJ9"));
        assert!(!redacted.contains("sk-proj-1234567890abcdef"));
        assert!(!redacted.contains("AIzaSyA1234567890abcdef"));
        assert!(redacted.contains("Bearer [REDACTED]"));
        assert!(redacted.contains("[REDACTED_KEY]"));
    }

    #[test]
    fn valida_path_sem_diretorio_pai_funciona() {
        // Apenas nome do arquivo sem caminho - extensão válida
        let result = validate_export_path("arquivo.txt", "txt");
        assert!(result.is_ok());
    }

    // ── parse_md_line: bold + italic combinado ──────────────────────────────

    #[test]
    fn parse_md_line_nao_panica_com_bold_italic() {
        let _p = parse_md_line("***negrito e itálico*** texto normal");
    }

    #[test]
    fn parse_md_line_nao_panica_com_italic() {
        let _p = parse_md_line("texto *itálico* aqui");
    }

    #[test]
    fn parse_md_line_nao_panica_sem_formatacao() {
        let _p = parse_md_line("texto sem nenhum marcador");
    }

    // ── Sanitização de emojis, LaTeX, crases e citações ─────────────────────

    #[test]
    fn strip_emojis_remove_icones_e_preserva_acentos_e_moeda() {
        assert_eq!(
            strip_emojis("🎯 Treino 1: Controle de R$ 2.500 — São Paulo"),
            "Treino 1: Controle de R$ 2.500 — São Paulo"
        );
        assert_eq!(
            strip_emojis("📜 Pergaminho de Treino ⚡"),
            "Pergaminho de Treino"
        );
    }

    // Mesmos casos do teste de stripEmojis (web/src/__tests__/export.test.ts)
    #[test]
    fn strip_emojis_preserva_enfase_lacunas_e_contas() {
        let cases = [
            ("*Não desista! 🕷️*", "*Não desista!*"),
            ("**🎯 Missão** agora", "**Missão** agora"),
            ("Veja 🎯 **isto** e 🕷️ *aquilo*", "Veja **isto** e *aquilo*"),
            ("* 🎯 item de lista", "* item de lista"),
            ("_Vamos ⚽ _", "_Vamos_"),
            ("***Top 🔥***.", "***Top***."),
            ("- 🎯 **Meta 🎯**: ok", "- **Meta**: ok"),
            ("**Nota: *a* 🎯**", "**Nota: *a***"),
            ("**a** 🎯 **b**", "**a** **b**"),
            ("x 😀*y*", "x *y*"),
            ("*🕷️*", ""),
            ("2 * 3 ⭐ * 4", "2 * 3 * 4"),
            ("Nome: ____ 📝 ____", "Nome: ____ ____"),
            ("👨‍👩‍👧 família", "família"),
            ("🇧🇷 Brasil", "Brasil"),
        ];
        for (input, expected) in cases {
            assert_eq!(strip_emojis(input), expected, "entrada: {input}");
        }
    }

    #[test]
    fn convert_latex_converte_frac_e_text_preservando_reais() {
        let input = r#"$$\text{Velocidade Média} = \frac{\text{Distância}}{\text{Tempo}}$$"#;
        assert_eq!(
            convert_latex_to_readable(input),
            "Velocidade Média = Distância / Tempo"
        );

        let currency = "Recebe R$ 2.500 e gasta R$ 1.750 por mês.";
        assert_eq!(convert_latex_to_readable(currency), currency);
    }

    #[test]
    fn md_inline_to_html_remove_crases_emojis_e_latex() {
        let out = md_inline_to_html(
            "🎯 **Dica:** Faça `2.500 - 1.750` com `15%` e $$\\frac{240}{3} = 80$$",
        );
        assert!(!out.contains('`'), "got: {out}");
        assert!(!out.contains("🎯"), "got: {out}");
        assert!(!out.contains("$$"), "got: {out}");
        assert!(out.contains("<strong>Dica:</strong>"), "got: {out}");
        assert!(out.contains("2.500 - 1.750"), "got: {out}");
        assert!(out.contains("240 / 3 = 80"), "got: {out}");
    }

    #[test]
    fn pdf_com_citacao_bold_crases_latex_e_sublistas_gera_arquivo_valido() {
        let dir = env::temp_dir().join("pbl_test_export_rich_clean.pdf");
        let path = dir.to_str().unwrap().to_string();
        let sample = "# 🎯 Missão Ninja\n\n\
            > **Dica do Jiraiya-Sensei:** Faça `2.500 - 1.750` com calma!\n\n\
            $$\\text{Velocidade Média} = \\frac{\\text{Distância}}{\\text{Tempo}}$$\n\n\
            - Item principal com **negrito** e `15%`\n\
              - Sub-item indentado com `240 ÷ 3 = 80`\n";
        let result = export_file_sync(sample, "pdf", &path);
        assert!(result.is_ok(), "erro PDF: {:?}", result);
        assert!(fs::metadata(&path).unwrap().len() > 100);
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn helpers_de_template_detectam_cabecalho_titulo_questoes_e_alternativas() {
        assert!(is_exam_header_line(
            "**Nome:** ______________________________"
        ));
        assert!(is_exam_header_line(
            "**Turma:** ____________ **Data:** ____/____/________ **Nota:** _____"
        ));
        assert!(!is_exam_header_line("Questão 1. Quanto sobra?"));

        assert!(looks_like_implicit_title(
            "Aventura na Rota Inicial: Desafio da Pokédex"
        ));
        assert!(!looks_like_implicit_title(
            "Olá, Treinadores! Vamos começar a prova!"
        ));
        assert!(!looks_like_implicit_title("Questão 1. Quanto sobra?"));

        assert_eq!(
            split_question_prefix("Questão 1. Na nossa jornada, quanto sobra?"),
            Some((
                "Questão 1.".to_string(),
                "Na nossa jornada, quanto sobra?".to_string()
            ))
        );
        assert_eq!(
            split_question_prefix("**Questão 2:** Qual o preço final?"),
            Some(("Questão 2:".to_string(), "Qual o preço final?".to_string()))
        );

        assert_eq!(
            split_alternative_prefix("A) R$ 650"),
            Some(("A)".to_string(), "R$ 650".to_string()))
        );
        assert_eq!(
            split_alternative_prefix("**b)** R$ 700"),
            Some(("B)".to_string(), "R$ 700".to_string()))
        );
    }

    #[test]
    fn pdf_e_docx_de_prova_completa_com_cabecalho_e_alternativas_geram_arquivos_validos() {
        let exam = "**Nome:** ______________________________\n\
            **Professor(a):** ______________________________\n\
            **Turma:** ____________  **Data:** ____/____/________  **Nota:** _____\n\n\
            Aventura na Rota Inicial: Desafio da Pokédex\n\n\
            Olá, Treinadores! Vamos encarar este desafio com foco!\n\n\
            Questão 1. Um Treinador recebe R$ 2.500 e gasta R$ 1.750. Quanto sobra?\n\
            A) R$ 650\n\
            B) R$ 700\n\
            C) R$ 750\n\
            D) R$ 850\n\n\
            Continue firme nos estudos!";

        let pdf_path = temp_path("pbl_test_exam_template.pdf");
        assert!(export_file_sync(exam, "pdf", &pdf_path).is_ok());
        assert!(fs::metadata(&pdf_path).unwrap().len() > 200);
        let _ = fs::remove_file(&pdf_path);

        let docx_path = temp_path("pbl_test_exam_template.docx");
        assert!(export_file_sync(exam, "docx", &docx_path).is_ok());
        assert!(fs::metadata(&docx_path).unwrap().len() > 200);
        let _ = fs::remove_file(&docx_path);
    }
}
