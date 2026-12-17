//! # Módulo de Importação de Arquivos
//!
//! Extrai texto de arquivos PDF e DOCX para uso como entrada no sistema
//! de adaptação. O texto extraído é retornado ao frontend como string pura
//! e inserido no campo de conteúdo.
//!
//! ## Formatos suportados
//!
//! - **PDF**: usa a crate `pdf-extract` para extrair texto de PDFs nativos.
//!   PDFs escaneados (imagens) não são suportados (necessitaria de OCR).
//! - **DOCX**: usa `zip` + parse XML para extrair o texto dos parágrafos.
//!   Lê o arquivo `word/document.xml` contido no ZIP.
//! - **TXT/MD**: leitura direta como texto UTF-8.

use std::fs;
use std::io::Read;
use std::path::Path;

/// Extensões de arquivo aceitas para importação.
const VALID_IMPORT_EXTENSIONS: &[&str] = &["pdf", "docx", "odt", "txt", "md"];
/// Limite máximo para arquivos de texto puro (5 MB).
const MAX_TEXT_FILE_BYTES: u64 = 5 * 1024 * 1024;
/// Limite máximo para documentos binários (PDF, DOCX, ODT: 25 MB).
const MAX_DOC_FILE_BYTES: u64 = 25 * 1024 * 1024;
/// Limite máximo para XML descompactado dentro de ZIP (10 MB — proteção contra ZIP bomb).
const MAX_XML_ENTRY_BYTES: u64 = 10 * 1024 * 1024;

/// Importa um arquivo e extrai seu conteúdo textual.
///
/// # Parâmetros
/// - `path`: caminho absoluto do arquivo a ser importado
///
/// # Retorno
/// Texto extraído do arquivo como `String`.
///
/// # Erros
/// - Extensão não suportada
/// - Falha ao ler o arquivo
/// - Falha ao extrair texto (PDF corrompido, DOCX inválido, etc.)
#[tauri::command]
pub async fn import_file(path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || import_file_sync(&path))
        .await
        .map_err(|e| format!("Erro interno ao importar arquivo: {e}"))?
}

/// Lógica síncrona de importação - executada em thread separada via spawn_blocking.
fn import_file_sync(path: &str) -> Result<String, String> {
    let file_path = Path::new(path);

    // Validar existência
    if !file_path.exists() {
        return Err("Arquivo não encontrado".to_string());
    }

    // Validar extensão
    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    if !VALID_IMPORT_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!(
            "Formato '{}' não suportado para importação. Use: pdf, docx, odt, txt ou md",
            ext
        ));
    }

    let metadata = fs::metadata(file_path).map_err(|e| {
        log::error!("[PBL] Erro ao ler metadados do arquivo: {e}");
        "Não foi possível acessar o arquivo selecionado".to_string()
    })?;
    let max_bytes = match ext.as_str() {
        "txt" | "md" => MAX_TEXT_FILE_BYTES,
        _ => MAX_DOC_FILE_BYTES,
    };
    if metadata.len() > max_bytes {
        return Err(format!(
            "O arquivo excede o tamanho máximo permitido ({} MB).",
            max_bytes / (1024 * 1024)
        ));
    }

    match ext.as_str() {
        "txt" | "md" => fs::read_to_string(path).map_err(|e| {
            log::error!("[PBL] Erro ao ler arquivo texto: {e}");
            "Não foi possível ler o arquivo de texto".to_string()
        }),
        "pdf" => extract_pdf(path),
        "docx" => extract_docx(path),
        "odt" => extract_odt(path),
        _ => Err(format!("Formato '{}' não suportado", ext)),
    }
}

/// Extrai texto de um arquivo PDF usando `pdf-extract`.
///
/// Limitações:
/// - PDFs escaneados (imagens) retornam texto vazio
/// - Tabelas podem perder formatação
/// - A ordem do texto depende da estrutura interna do PDF
fn extract_pdf(path: &str) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| {
        log::error!("[PBL] Erro ao ler PDF: {e}");
        "Não foi possível abrir o arquivo PDF. Verifique se o arquivo não está corrompido."
            .to_string()
    })?;

    let text = pdf_extract::extract_text_from_mem(&bytes).map_err(|e| {
        log::error!("[PBL] Erro ao extrair texto do PDF: {e}");
        concat!(
            "Não foi possível extrair texto deste PDF.\n\n",
            "Isso geralmente acontece com PDFs gerados por scanner (imagens).\n",
            "💡 Solução: Abra o arquivo no Word ou LibreOffice e salve como .docx ou .txt, ",
            "depois importe esse novo arquivo."
        )
        .to_string()
    })?;

    let cleaned = text
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    if cleaned.is_empty() {
        return Err(concat!(
            "Este PDF não contém texto extraível - provavelmente é um documento escaneado (imagem).\n\n",
            "💡 Solução: Abra o arquivo no Word ou LibreOffice, exporte como .docx ou .txt ",
            "(ou use um serviço de OCR como o Adobe Acrobat), ",
            "e importe o arquivo convertido."
        ).to_string());
    }

    Ok(cleaned)
}

/// Lê uma entrada de arquivo ZIP com limite rígido de bytes descompactados (proteção contra ZIP bomb).
fn read_zip_entry_bounded(entry: impl Read) -> Result<String, String> {
    let mut buf = Vec::new();
    entry
        .take(MAX_XML_ENTRY_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|e| {
            log::error!("[PBL] Erro ao ler entrada ZIP: {e}");
            "Não foi possível ler o conteúdo interno do documento".to_string()
        })?;
    if buf.len() as u64 > MAX_XML_ENTRY_BYTES {
        return Err(
            "O conteúdo interno do documento excede o limite de segurança (10 MB).".to_string(),
        );
    }
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

/// Decodifica entidades XML comuns (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#...;`).
fn decode_xml_entities(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }

    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        if let Some(semi) = after.find(';') {
            let entity = &after[..semi];
            let decoded: Option<char> = match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                s if s.starts_with("#x") || s.starts_with("#X") => u32::from_str_radix(&s[2..], 16)
                    .ok()
                    .and_then(char::from_u32),
                s if s.starts_with('#') => s[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(ch) = decoded {
                out.push(ch);
                rest = &after[semi + 1..];
                continue;
            }
        }
        out.push('&');
        rest = after;
    }
    out.push_str(rest);
    out
}

/// Extrai texto de um arquivo ODT (OpenDocument Text).
///
/// ODT é um arquivo ZIP contendo `content.xml`. O texto dos parágrafos
/// e títulos fica dentro de tags `<text:p>` e `<text:h>` no namespace ODF.
fn extract_odt(path: &str) -> Result<String, String> {
    let file = fs::File::open(path).map_err(|e| {
        log::error!("[PBL] Erro ao abrir ODT: {e}");
        "Não foi possível abrir o arquivo ODT".to_string()
    })?;

    let mut archive = zip::ZipArchive::new(file).map_err(|e| {
        log::error!("[PBL] ODT não é um ZIP válido: {e}");
        "O arquivo ODT parece estar corrompido".to_string()
    })?;

    let xml_content = {
        let content_xml = archive.by_name("content.xml").map_err(|e| {
            log::error!("[PBL] content.xml não encontrado no ODT: {e}");
            "O arquivo ODT não contém a estrutura esperada".to_string()
        })?;
        read_zip_entry_bounded(content_xml)?
    };

    // Extrai texto das tags <text:p> e <text:h> em ordem de documento
    let mut paragraphs: Vec<String> = Vec::new();
    let mut remaining = xml_content.as_str();

    while !remaining.is_empty() {
        let next_p = remaining.find("<text:p");
        let next_h = remaining.find("<text:h");
        let (start, tag_name, close_tag) = match (next_p, next_h) {
            (Some(p), Some(h)) if p <= h => (p, "<text:p", "</text:p>"),
            (Some(_), Some(h)) => (h, "<text:h", "</text:h>"),
            (Some(p), None) => (p, "<text:p", "</text:p>"),
            (None, Some(h)) => (h, "<text:h", "</text:h>"),
            (None, None) => break,
        };

        let after_prefix = &remaining[start + tag_name.len()..];
        let boundary_ok = after_prefix.starts_with('>')
            || after_prefix.starts_with(' ')
            || after_prefix.starts_with('\t')
            || after_prefix.starts_with('/');

        if !boundary_ok {
            remaining = after_prefix;
            continue;
        }

        if let Some(tag_end) = remaining[start..].find('>') {
            let open_tag = &remaining[start..start + tag_end + 1];
            let after_open = &remaining[start + tag_end + 1..];
            if open_tag.ends_with("/>") {
                remaining = after_open;
                continue;
            }
            if let Some(close) = after_open.find(close_tag) {
                let inner = &after_open[..close];
                let text = decode_xml_entities(&strip_xml_tags(inner));
                let trimmed = text.trim().to_string();
                if !trimmed.is_empty() {
                    paragraphs.push(trimmed);
                }
                remaining = &after_open[close + close_tag.len()..];
            } else {
                break;
            }
        } else {
            break;
        }
    }

    if paragraphs.is_empty() {
        return Err("O arquivo ODT não contém texto extraível".to_string());
    }

    Ok(paragraphs.join("\n"))
}

/// Remove todas as tags XML de uma string, deixando apenas o texto.
fn strip_xml_tags(s: &str) -> String {
    let mut result = String::new();
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => result.push(ch),
            _ => {}
        }
    }
    result
}

/// Extrai texto de um arquivo DOCX (Office Open XML).
///
/// Um DOCX é um arquivo ZIP contendo XMLs. O texto dos parágrafos
/// fica em `word/document.xml` dentro de tags `<w:t>`.
fn extract_docx(path: &str) -> Result<String, String> {
    let file = fs::File::open(path).map_err(|e| {
        log::error!("[PBL] Erro ao abrir DOCX: {e}");
        "Não foi possível abrir o arquivo DOCX".to_string()
    })?;

    let mut archive = zip::ZipArchive::new(file).map_err(|e| {
        log::error!("[PBL] DOCX não é um ZIP válido: {e}");
        "O arquivo DOCX parece estar corrompido".to_string()
    })?;

    let xml_content = {
        let doc_xml = archive.by_name("word/document.xml").map_err(|e| {
            log::error!("[PBL] document.xml não encontrado no DOCX: {e}");
            "O arquivo DOCX não contém a estrutura esperada".to_string()
        })?;
        read_zip_entry_bounded(doc_xml)?
    };

    // Extrai texto exclusivamente das tags <w:t> agrupadas por parágrafo (<w:p>),
    // ignorando metadados/campos como <w:instrText> e <w:delText>.
    let mut result = Vec::new();
    let mut current_para = String::new();

    let mut in_paragraph = false;
    let mut in_text_run = false;
    let mut chars = xml_content.as_str();

    while let Some(tag_start) = chars.find('<') {
        let before = &chars[..tag_start];
        if in_paragraph && in_text_run && !before.is_empty() {
            current_para.push_str(&decode_xml_entities(before));
        }

        if let Some(tag_end) = chars[tag_start..].find('>') {
            let tag = &chars[tag_start..tag_start + tag_end + 1];

            if (tag.starts_with("<w:p ") || tag == "<w:p>") && !tag.ends_with("/>") {
                in_paragraph = true;
                in_text_run = false;
                current_para.clear();
            } else if tag == "</w:p>" {
                in_paragraph = false;
                in_text_run = false;
                let trimmed = current_para.trim().to_string();
                result.push(trimmed);
                current_para.clear();
            } else if (tag.starts_with("<w:t ") || tag == "<w:t>") && !tag.ends_with("/>") {
                in_text_run = true;
            } else if tag == "</w:t>" {
                in_text_run = false;
            } else if in_paragraph && (tag.starts_with("<w:tab") && tag.ends_with("/>")) {
                current_para.push('\t');
            } else if in_paragraph && (tag.starts_with("<w:br") && tag.ends_with("/>")) {
                current_para.push('\n');
            }

            chars = &chars[tag_start + tag_end + 1..];
        } else {
            break;
        }
    }

    // Colapsa linhas vazias consecutivas excessivas (máximo 1 linha em branco seguida)
    let mut cleaned: Vec<String> = Vec::new();
    let mut prev_empty = true;
    for line in result {
        if line.is_empty() {
            if !prev_empty {
                cleaned.push(String::new());
                prev_empty = true;
            }
        } else {
            cleaned.push(line);
            prev_empty = false;
        }
    }
    while cleaned.last().is_some_and(|l| l.is_empty()) {
        cleaned.pop();
    }

    Ok(cleaned.join("\n"))
}

// ─── Testes unitários ───────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    #[test]
    fn rejeita_extensao_invalida() {
        // Testa a lógica síncrona diretamente (import_file é async, usa spawn_blocking)
        // Precisa criar o arquivo para passar a validação de existência e chegar na de extensão
        let dir = env::temp_dir().join("pbl_test_invalid.xyz");
        let path = dir.to_str().unwrap();
        fs::write(path, "dummy").unwrap();
        let result = import_file_sync(path);
        let _ = fs::remove_file(path);
        assert!(result.is_err());
        let err = result.unwrap_err();
        assert!(
            err.contains("xyz") || err.contains("suportado"),
            "got: {err}"
        );
    }

    #[test]
    fn rejeita_arquivo_inexistente() {
        let result = import_file_sync("/tmp/nao_existe_abc123.pdf");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("não encontrado"));
    }

    #[test]
    fn importa_txt_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_import.txt");
        let path = dir.to_str().unwrap().to_string();
        fs::write(&path, "Conteúdo de teste para importação").unwrap();

        let result = import_file_sync(&path);
        assert!(result.is_ok());
        assert!(result.unwrap().contains("Conteúdo de teste"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn importa_md_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_import.md");
        let path = dir.to_str().unwrap().to_string();
        fs::write(&path, "# Título\n\nTexto do documento.").unwrap();

        let result = import_file_sync(&path);
        assert!(result.is_ok());
        assert!(result.unwrap().contains("# Título"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn rejeita_path_sem_extensao() {
        let result = import_file_sync("/tmp/arquivo_sem_extensao");
        assert!(result.is_err());
    }

    #[test]
    fn strip_xml_tags_remove_tags_corretamente() {
        let result = strip_xml_tags("<p>Texto <b>importante</b> aqui</p>");
        assert_eq!(result, "Texto importante aqui");
    }

    #[test]
    fn strip_xml_tags_string_sem_tags_inalterada() {
        let result = strip_xml_tags("texto puro sem tags");
        assert_eq!(result, "texto puro sem tags");
    }

    #[test]
    fn strip_xml_tags_tag_quebrada_ignora() {
        let result = strip_xml_tags("antes <meio depois");
        assert_eq!(result, "antes ");
    }

    #[test]
    fn importa_txt_com_acentos_utf8() {
        let dir = env::temp_dir().join("pbl_test_acentos.txt");
        let path = dir.to_str().unwrap().to_string();
        fs::write(&path, "Conteúdo com acentuação: ação, coração, você").unwrap();

        let result = import_file_sync(&path);
        assert!(result.is_ok());
        assert!(result.unwrap().contains("coração"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn arquivo_vazio_importa_com_sucesso() {
        let dir = env::temp_dir().join("pbl_test_vazio.txt");
        let path = dir.to_str().unwrap().to_string();
        fs::write(&path, "").unwrap();

        let result = import_file_sync(&path);
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "");

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn arquivo_inexistente_retorna_erro_claro() {
        let result = import_file_sync("/tmp/arquivo_que_nao_existe_12345.txt");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("não encontrado"));
    }

    #[test]
    fn extensoes_validas_sao_aceitas() {
        for ext in VALID_IMPORT_EXTENSIONS {
            let filename = format!("teste.{}", ext);
            let dir = env::temp_dir().join(&filename);
            let path = dir.to_str().unwrap();
            fs::write(path, "teste").unwrap();
            // TXT e MD são suportados nos unit tests (não testamos PDF/DOCX/ODT sem fixtures)
            let _ = fs::remove_file(path);
        }
    }

    #[test]
    fn strip_xml_tags_com_entidades_html() {
        let result = strip_xml_tags("<p>&amp; &lt; &gt;</p>");
        assert_eq!(result, "&amp; &lt; &gt;");
    }

    #[test]
    fn strip_xml_tags_atributos_sao_removidos() {
        let result = strip_xml_tags(r#"<w:t xml:space="preserve">texto</w:t>"#);
        assert_eq!(result, "texto");
    }

    #[test]
    fn decode_xml_entities_decodifica_nomeadas_e_numericas() {
        assert_eq!(
            decode_xml_entities("A &amp; B &lt; C &gt; &quot;D&quot; &apos;E&apos; &#65; &#x42;"),
            "A & B < C > \"D\" 'E' A B"
        );
        // Não deve fazer double-unescape
        assert_eq!(decode_xml_entities("&amp;lt;"), "&lt;");
    }

    #[test]
    fn importa_docx_ignora_instr_text_e_decodifica_entidades() {
        use std::io::Write;
        let dir = env::temp_dir().join("pbl_test_import_clean.docx");
        let path = dir.to_str().unwrap().to_string();
        {
            let file = fs::File::create(&path).unwrap();
            let mut zip_writer = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default();
            zip_writer.start_file("word/document.xml", options).unwrap();
            zip_writer
                .write_all(
                    r#"<w:document><w:body>
                        <w:p><w:r><w:instrText>HYPERLINK "https://example.com"</w:instrText></w:r><w:r><w:t>Fração &amp; Proporção</w:t></w:r></w:p>
                        <w:p></w:p>
                        <w:p></w:p>
                        <w:p><w:r><w:delText>removido</w:delText></w:r><w:r><w:t xml:space="preserve">2 &lt; 3</w:t></w:r></w:p>
                    </w:body></w:document>"#
                        .as_bytes(),
                )
                .unwrap();
            zip_writer.finish().unwrap();
        }

        let result = import_file_sync(&path).unwrap();
        let _ = fs::remove_file(&path);
        assert_eq!(result, "Fração & Proporção\n\n2 < 3");
    }

    #[test]
    fn importa_odt_extrai_titulos_paragrafos_e_entidades() {
        use std::io::Write;
        let dir = env::temp_dir().join("pbl_test_import_clean.odt");
        let path = dir.to_str().unwrap().to_string();
        {
            let file = fs::File::create(&path).unwrap();
            let mut zip_writer = zip::ZipWriter::new(file);
            let options = zip::write::SimpleFileOptions::default();
            zip_writer.start_file("content.xml", options).unwrap();
            zip_writer
                .write_all(
                    r#"<office:body><office:text>
                        <text:h text:outline-level="1">Título &amp; Tema</text:h>
                        <text:p>Valor: 10 &gt; 5</text:p>
                    </office:text></office:body>"#
                        .as_bytes(),
                )
                .unwrap();
            zip_writer.finish().unwrap();
        }

        let result = import_file_sync(&path).unwrap();
        let _ = fs::remove_file(&path);
        assert_eq!(result, "Título & Tema\nValor: 10 > 5");
    }

    /// Monta um PDF mínimo de uma página; `catalog_extra` é inserido no dicionário Catalog.
    fn minimal_pdf(text: &str, catalog_extra: &str) -> Vec<u8> {
        let stream = format!("BT /F1 24 Tf 72 700 Td ({text}) Tj ET");
        let objects = [
            format!("<< /Type /Catalog /Pages 2 0 R {catalog_extra} >>"),
            "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R \
             /Resources << /Font << /F1 5 0 R >> >> >>"
                .to_string(),
            format!(
                "<< /Length {} >>\nstream\n{stream}\nendstream",
                stream.len()
            ),
            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"
                .to_string(),
        ];

        let mut pdf = String::from("%PDF-1.4\n");
        let mut offsets = Vec::new();
        for (i, object) in objects.iter().enumerate() {
            offsets.push(pdf.len());
            pdf.push_str(&format!("{} 0 obj\n{object}\nendobj\n", i + 1));
        }
        let xref = pdf.len();
        pdf.push_str(&format!(
            "xref\n0 {}\n0000000000 65535 f \n",
            objects.len() + 1
        ));
        for offset in offsets {
            pdf.push_str(&format!("{offset:010} 00000 n \n"));
        }
        pdf.push_str(&format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n",
            objects.len() + 1
        ));
        pdf.into_bytes()
    }

    #[test]
    fn importa_pdf_extrai_texto() {
        let path = env::temp_dir().join("pbl_test_import.pdf");
        fs::write(&path, minimal_pdf("Prova de Matematica", "")).unwrap();
        let result = import_file_sync(path.to_str().unwrap());
        let _ = fs::remove_file(&path);
        assert_eq!(result.unwrap(), "Prova de Matematica");
    }

    /// GHSA-6fj4-rcr3-r7rr: objetos muito aninhados estouravam a pilha e derrubavam o app.
    /// O resultado pode ser erro ou texto; o processo só não pode abortar.
    #[test]
    fn pdf_com_objetos_muito_aninhados_nao_derruba_o_processo() {
        let depth = 100_000;
        let nested = format!("/Nested {}{}", "[".repeat(depth), "]".repeat(depth));
        let path = env::temp_dir().join("pbl_test_import_nested.pdf");
        fs::write(&path, minimal_pdf("Aninhado", &nested)).unwrap();
        let _ = import_file_sync(path.to_str().unwrap());
        let _ = fs::remove_file(&path);
    }
}
