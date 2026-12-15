/**
 * @module export
 * @description Exportação de conteúdo adaptado para diferentes formatos.
 *
 * Funciona inteiramente no browser via Blob + download link.
 * Usado pela versão web (sem backend Rust).
 *
 * Formatos suportados:
 * - **txt/html/md**: gravação direta como texto
 * - **docx**: geração via objeto Blob (conteúdo em texto plano)
 * - **pdf**: abre o diálogo de impressão nativo do browser (Salvar como PDF)
 */

import { t as tStandalone, getLocale } from "./i18n";

function isEmojiCodePoint(cp: number): boolean {
  return (
    cp === 0xfe0e ||
    cp === 0xfe0f ||
    cp === 0x200d ||
    cp === 0x20e3 ||
    (cp >= 0x2300 && cp <= 0x23ff) ||
    (cp >= 0x2600 && cp <= 0x27bf) ||
    (cp >= 0x2b00 && cp <= 0x2bff) ||
    (cp >= 0x1f000 && cp <= 0x1faff) ||
    (cp >= 0xe0020 && cp <= 0xe007f)
  );
}

/** Ênfase Markdown usa de 1 a 3 marcadores; sequências maiores são lacunas ("____") ou linhas. */
const MAX_EMPHASIS_LENGTH = 3;

const isBoundary = (ch: string | undefined) =>
  ch === undefined || /[\s.,;:!?()[\]"'“”]/.test(ch);

/** Sequência de `*` ou `_` que começa em `start`, andando em `step`; vazia se não for ênfase. */
function markerRun(chars: string[], start: number, step: 1 | -1): string {
  const marker = chars[start];
  if (marker !== "*" && marker !== "_") return "";
  let run = "";
  for (let i = start; chars[i] === marker; i += step) run += marker;
  return run.length <= MAX_EMPHASIS_LENGTH ? run : "";
}

/** Indica se a última ocorrência de `marker` em `chars` abre uma ênfase ("*texto"). */
function hasOpenEmphasis(chars: string[], marker: string): boolean {
  for (let i = chars.length - 1; i >= 0; i--) {
    const run = markerRun(chars, i, -1);
    if (run === marker) {
      const next = chars[i + 1];
      return (
        isBoundary(chars[i - run.length]) && next !== undefined && next !== " "
      );
    }
    while (i > 0 && chars[i - 1] === chars[i] && "*_".includes(chars[i])) i--;
  }
  return false;
}

/**
 * Remove emojis/pictogramas preservando acentos, CJK, cirílico e símbolos matemáticos básicos.
 *
 * O espaço que sobra de um emoji colado a um marcador ("*fim! 🕷️*" -> "*fim! *")
 * impediria o Markdown de aplicar a ênfase, por isso também é removido.
 * Manter em sincronia com `strip_emojis` em `interface/src-tauri/src/export.rs`.
 */
export function stripEmojis(text: string): string {
  const chars = Array.from(text);
  const isEmoji = (ch: string) => isEmojiCodePoint(ch.codePointAt(0) ?? 0);
  const out: string[] = [];

  for (let i = 0; i < chars.length; ) {
    if (!isEmoji(chars[i])) {
      out.push(chars[i++]);
      continue;
    }
    let end = i;
    while (end < chars.length && (isEmoji(chars[end]) || chars[end] === " ")) end++;

    const before = markerRun(out, out.length - 1, -1);
    const opens = before !== "" && isBoundary(out[out.length - 1 - before.length]);
    const after = markerRun(chars, end, 1);
    const closes = after !== "" && isBoundary(chars[end + after.length]);

    if (opens && closes && before === after) {
      // Ênfase que só continha emoji
      out.length -= before.length;
      end += after.length;
    } else if (closes && hasOpenEmphasis(out, after)) {
      while (out[out.length - 1] === " ") out.pop();
    } else if (!opens && chars.slice(i, end).includes(" ")) {
      out.push(" ");
    }
    i = end;
  }
  return out.join("").replace(/ {2,}/g, " ").trim();
}

function extractBraced(s: string): [string, string] | null {
  if (!s.startsWith("{")) return null;
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}") {
      depth--;
      if (depth === 0) return [s.slice(1, i), s.slice(i + 1)];
    }
  }
  return null;
}

function convertLatexExpr(expr: string): string {
  let s = expr
    .trim()
    .replace(/\\(left|right|quad|qquad|,|;|:|!)/g, " ");

  for (const cmd of [
    "\\text",
    "\\mathrm",
    "\\mathbf",
    "\\textbf",
    "\\textit",
    "\\operatorname",
  ]) {
    let idx = s.indexOf(cmd);
    while (idx !== -1) {
      const after = s.slice(idx + cmd.length).trimStart();
      const braced = extractBraced(after);
      if (!braced) break;
      s = s.slice(0, idx) + braced[0] + braced[1];
      idx = s.indexOf(cmd);
    }
  }

  let fracIdx = s.indexOf("\\frac");
  while (fracIdx !== -1) {
    const after = s.slice(fracIdx + 5).trimStart();
    const num = extractBraced(after);
    if (!num) break;
    const den = extractBraced(num[1].trimStart());
    if (!den) break;
    s = `${s.slice(0, fracIdx)}${convertLatexExpr(num[0])} / ${convertLatexExpr(den[0])}${den[1]}`;
    fracIdx = s.indexOf("\\frac");
  }

  let sqrtIdx = s.indexOf("\\sqrt");
  while (sqrtIdx !== -1) {
    const after = s.slice(sqrtIdx + 5).trimStart();
    const inner = extractBraced(after);
    if (!inner) break;
    const clean = convertLatexExpr(inner[0]);
    const formatted = clean.includes(" ") ? `√(${clean})` : `√${clean}`;
    s = `${s.slice(0, sqrtIdx)}${formatted}${inner[1]}`;
    sqrtIdx = s.indexOf("\\sqrt");
  }

  const symbols: [string, string][] = [
    ["\\times", "×"],
    ["\\div", "÷"],
    ["\\cdot", "·"],
    ["\\pm", "±"],
    ["\\leq", "≤"],
    ["\\le", "≤"],
    ["\\geq", "≥"],
    ["\\ge", "≥"],
    ["\\neq", "≠"],
    ["\\ne", "≠"],
    ["\\approx", "≈"],
    ["\\infty", "∞"],
    ["\\pi", "π"],
    ["\\rightarrow", "->"],
    ["\\to", "->"],
    ["\\%", "%"],
  ];
  for (const [from, to] of symbols) {
    s = s.replaceAll(from, to);
  }

  return s.replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
}

/** Converte fórmulas LaTeX (`$$...$$`, `$...$`) em texto simples legível sem tocar valores monetários (`R$ 200`). */
export function convertLatexToReadable(text: string): string {
  // 1. Blocos $$...$$
  let out = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, inner: string) =>
    convertLatexExpr(inner),
  );

  // 2. Inline $...$ (evita confundir com R$ / US$)
  out = out.replace(/(?<!R|US)\$([^\n$]+?)\$/g, (full, inner: string) => {
    if (inner.startsWith(" ") || inner.endsWith(" ")) return full;
    if (/[\\=^_]/.test(inner)) {
      return convertLatexExpr(inner);
    }
    return full;
  });

  // 3. Comandos LaTeX soltos fora de $
  if (out.includes("\\frac") || out.includes("\\text{")) {
    out = out
      .split("\n")
      .map((line) =>
        line.includes("\\frac") || line.includes("\\text{")
          ? convertLatexExpr(line)
          : line,
      )
      .join("\n");
  }

  return out;
}

/** Sanitiza texto para exportação limpa (remove emojis e converte LaTeX para leitura natural). */
export function cleanExportText(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const leading = line.match(/^\s*/)?.[0] ?? "";
      const cleaned = stripEmojis(convertLatexToReadable(line.trim())).trim();
      return cleaned ? `${leading}${cleaned}` : "";
    })
    .join("\n");
}

/**
 * MIME types por formato de exportação.
 */
const MIME_TYPES: Record<string, string> = {
  txt: "text/plain",
  html: "text/html",
  md: "text/markdown",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pdf: "application/pdf",
};

/**
 * Força o download de um arquivo no browser.
 *
 * Cria um Blob com o conteúdo, gera uma URL temporária e força
 * o download via link invisível com atributo `download`.
 *
 * @param content - Conteúdo textual do arquivo
 * @param filename - Nome do arquivo para download
 * @param mimeType - MIME type do conteúdo
 */
function downloadBlob(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Converte conteúdo texto/markdown em HTML básico para exportação.
 *
 * Parser simples que reconhece:
 * - `# H1`, `## H2`, `### H3` → headings
 * - `**texto**` → negrito
 * - `---` → separador `<hr>`
 * - Linhas em branco → `<br>`
 * - Texto normal → `<p>`
 */
export function textToHtml(content: string): string {
  const lines = cleanExportText(content).split("\n");
  const bodyParts: string[] = [];
  let inUl = false;
  let inOl = false;

  for (const line of lines) {
    const t = line.trim();

    const isUl = t.startsWith("- ") || t.startsWith("+ ") || (t.startsWith("* ") && !t.startsWith("**"));
    const isOl = /^\d+\.\s/.test(t);

    if (!isUl && inUl) { bodyParts.push("</ul>"); inUl = false; }
    if (!isOl && inOl) { bodyParts.push("</ol>"); inOl = false; }

    if (!t) {
      bodyParts.push("<br>");
    } else if (t === "---" || t === "___" || t === "***") {
      bodyParts.push("<hr>");
    } else if (t.startsWith("###### ")) {
      bodyParts.push(`<h6>${inlineMd(t.slice(7))}</h6>`);
    } else if (t.startsWith("##### ")) {
      bodyParts.push(`<h5>${inlineMd(t.slice(6))}</h5>`);
    } else if (t.startsWith("#### ")) {
      bodyParts.push(`<h4>${inlineMd(t.slice(5))}</h4>`);
    } else if (t.startsWith("### ")) {
      bodyParts.push(`<h3>${inlineMd(t.slice(4))}</h3>`);
    } else if (t.startsWith("## ")) {
      bodyParts.push(`<h2>${inlineMd(t.slice(3))}</h2>`);
    } else if (t.startsWith("# ")) {
      bodyParts.push(`<h1>${inlineMd(t.slice(2))}</h1>`);
    } else if (t.startsWith("> ")) {
      bodyParts.push(`<blockquote>${inlineMd(t.slice(2))}</blockquote>`);
    } else if (isUl) {
      if (!inUl) { bodyParts.push("<ul>"); inUl = true; }
      bodyParts.push(`  <li>${inlineMd(t.slice(2).trim())}</li>`);
    } else if (isOl) {
      if (!inOl) { bodyParts.push("<ol>"); inOl = true; }
      const rest = t.replace(/^\d+\.\s/, "");
      bodyParts.push(`  <li>${inlineMd(rest)}</li>`);
    } else {
      bodyParts.push(`<p>${inlineMd(t)}</p>`);
    }
  }

  if (inUl) bodyParts.push("</ul>");
  if (inOl) bodyParts.push("</ol>");

  const body = bodyParts.join("\n");

  return `<!DOCTYPE html>
<html lang="${getLocale()}">
<head>
  <meta charset="UTF-8">
  <title>${tStandalone("export.htmlTitle", getLocale())}</title>
  <style>
    body { font-family: 'Liberation Sans', Arial, sans-serif; max-width: 800px; margin: 2rem auto; padding: 0 1.5rem; color: #222; line-height: 1.7; font-size: 14px; }
    h1 { text-align: center; font-size: 1.4rem; margin: 1.5rem 0; border-bottom: 2px solid #333; padding-bottom: 0.5rem; }
    h2 { font-size: 1.2rem; margin: 1.2rem 0 0.5rem; color: #333; }
    h3 { font-size: 1.05rem; margin: 1rem 0 0.4rem; }
    h4,h5,h6 { font-size: 1rem; margin: 0.8rem 0 0.3rem; }
    hr { border: none; border-top: 1px solid #ccc; margin: 1.5rem 0; }
    p { margin: 0.4rem 0; }
    blockquote { border-left: 3px solid #888; margin: 0.8rem 0; padding: 0.5rem 1rem; color: #555; font-style: italic; background: #f8f8f8; }
    ul, ol { margin: 0.5rem 0; padding-left: 2rem; }
    li { margin: 0.2rem 0; }
    strong { font-weight: bold; }
    em { font-style: italic; }
  </style>
</head>
<body>
${body}
</body>
</html>`;
}

/** Converte markdown inline para HTML (bold, italic, remove crases literais) */
function inlineMd(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>")
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>");
}

/**
 * Abre o diálogo de impressão do browser para salvar como PDF.
 *
 * Cria uma janela invisível com o conteúdo formatado em HTML,
 * abre o print dialog e fecha a janela após a impressão.
 */
function printAsPdf(content: string): void {
  const html = textToHtml(content);
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    throw new Error(
      tStandalone("export.popupBlocked", getLocale())
    );
  }
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.print();
    printWindow.close();
  }, 300);
}

/**
 * Exporta conteúdo adaptado no formato solicitado.
 *
 * Para txt/md: download direto como texto.
 * Para html: converte markdown-like para HTML e faz download.
 * Para docx: download como texto (simplificado).
 * Para pdf: abre o diálogo de impressão nativo.
 *
 * @param content - Conteúdo adaptado a ser exportado
 * @param format - Formato desejado: txt, html, md, docx ou pdf
 */
export function webExportFile(content: string, format: string): void {
  const filename = `adaptacao.${format}`;
  const mime = MIME_TYPES[format] || "text/plain";

  switch (format) {
    case "txt":
    case "md":
      downloadBlob(content, filename, mime);
      break;

    case "html": {
      const html = textToHtml(content);
      downloadBlob(html, filename, mime);
      break;
    }

    case "docx":
      // Limitação conhecida: exporta como texto sem formatação OOXML.
      // Para DOCX real com formatação avançada, o web usa a lib `docx` via web-exporters.ts
      console.warn("[PBL] export.ts DOCX: conteúdo salvo como texto plano. Use web-exporters.ts para DOCX formatado.");
      downloadBlob(content, filename, mime);
      break;

    case "pdf":
      printAsPdf(content);
      break;

    default:
      console.warn(`[PBL] Formato '${format}' não suportado na web.`);
  }
}
