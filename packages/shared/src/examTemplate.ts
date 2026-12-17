/**
 * @module examTemplate
 * @description Utilitário para template de prova escolar na exportação.
 *
 * Centraliza a lógica de remoção do cabeçalho gerado pela IA
 * (Nome, Professor, Turma, Data, Valor) e aplicação do template
 * de prova formatada com campos preenchíveis.
 *
 * Problema resolvido: a IA gera os campos de cabeçalho no markdown,
 * mas o frontend também insere esses campos no template HTML do PDF,
 * causando duplicação. Este módulo permite remover o cabeçalho da IA
 * e reaplicá-lo de forma controlada.
 */

import { marked } from "marked";
import DOMPurify from "dompurify";
import { cleanExportText } from "./export";

/** Escapa caracteres especiais HTML para evitar XSS em interpolações fora do conteúdo sanitizado. */
function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Remove o cabeçalho de prova gerado pela IA do conteúdo markdown.
 *
 * Detecta e remove:
 * - Linha de título: "MATÉRIA - AVALIAÇÃO ADAPTADA" (case-insensitive)
 * - Campos: Nome, Professor(a), Turma, Data, Valor
 * - Separadores "---" no início do conteúdo
 * - Espaços extras resultantes da remoção
 *
 * @param content - Conteúdo markdown bruto da IA
 * @returns Conteúdo sem o cabeçalho de prova
 */
export function stripExamHeader(content: string): string {
  let result = content;

  // Remove linha de título: "MATÉRIA - AVALIAÇÃO ADAPTADA"
  result = result.replace(/^.*?\bAVALIAÇÃO\s+ADAPTADA\b.*$/gim, "");

  // Remove campos do cabeçalho (Nome, Professor(a), Turma, Data, Valor)
  // Cada campo pode ocupar uma linha inteira com underscores e espaços
  result = result.replace(/^Nome:\s*[_ ]+$/gim, "");
  result = result.replace(/^Professor\(a\):\s*.*$/gim, "");
  result = result.replace(/^Turma:\s*[_ ]+.*$/gim, "");
  result = result.replace(/^Data:\s*[_/\s]+.*$/gim, "");
  result = result.replace(/^Valor:\s*[_ ]+.*$/gim, "");
  result = result.replace(/^Nota:\s*[_ ]+.*$/gim, "");

  // Remove separadores "---" isolados no início do conteúdo
  result = result.replace(/^---+$/gm, "");

  // Limpa linhas vazias consecutivas (máximo 2 quebras seguidas)
  result = result.replace(/\n{3,}/g, "\n\n");

  // Remove linhas vazias do início
  result = result.replace(/^\s*\n+/, "");

  return result;
}

/**
 * Gera o bloco de cabeçalho de prova como texto plano.
 *
 * Usado para exportações TXT e MD onde o template HTML não se aplica.
 *
 * @returns String com os campos de cabeçalho formatados
 */
export function buildExamHeaderText(_title?: string): string {
  const lines = [];
  lines.push("**Nome:** ______________________________");
  lines.push("**Professor(a):** ______________________________");
  lines.push("**Turma:** ____________  **Data:** ____/____/________  **Nota:** _____");
  lines.push("");
  lines.push("");
  return lines.join("\n");
}

/**
 * Insere cabeçalho de prova textual no conteúdo para exportação via backend (desktop/web).
 *
 * Remove o cabeçalho gerado pela IA e insere o template oficial com campos preenchíveis.
 * Usado por App.tsx (desktop) e WebApp.tsx (web) antes de enviar o conteúdo para export_file.
 *
 * @param content - Conteúdo bruto da IA
 * @returns Conteúdo com cabeçalho de prova no topo
 */
export function wrapExamContentWithHeader(content: string, title?: string): string {
  // Separa o conteúdo em múltiplas páginas se o marcador de page break existir
  const sections = content.split(/--- PAGE BREAK ---/gi);
  
  const wrappedSections = sections.map((section) => {
    const stripped = stripExamHeader(section);
    return buildExamHeaderText(title) + stripped;
  });

  return wrappedSections.join("\n\n--- PAGE BREAK ---\n\n");
}

/**
 * Converte conteúdo bruto da IA em HTML de prova completo com template A4.
 *
 * Fluxo: strip emojis → strip header da IA → parse markdown → sanitize →
 * envolve com template HTML de prova (A4, cabeçalho preenchível, rodapé).
 *
 * @param content - Conteúdo bruto da IA
 * @param subjectLabel - Nome da disciplina
 * @param personaDisplayName - Nome da persona
 * @param locale - Código de idioma
 * @param labels - Labels i18n
 * @returns HTML completo pronto para exportação
 */
export function buildExamHtml(
  content: string,
  subjectLabel: string,
  personaDisplayName: string,
  locale: string,
  labels: {
    adaptedActivity: string;
    nameField: string;
    teacherField: string;
    classField: string;
    dateField: string;
    valueField: string;
    footer: string;
    htmlTitle: string;
  },
): string {
  const sections = content.split(/--- PAGE BREAK ---/gi);
  
  const sanitizedSectionsHtml = sections.map((section) => {
    const stripped = cleanExportText(stripExamHeader(section)).replace(/`([^`\n]+)`/g, "$1");
    let parsedHtml: string;
    try {
      parsedHtml = marked.parse(stripped) as string;
    } catch {
      parsedHtml = `<pre>${escapeHtml(stripped)}</pre>`;
    }
    return DOMPurify.sanitize(parsedHtml);
  });

  return buildExamTemplateHtml(
    subjectLabel,
    sanitizedSectionsHtml,
    personaDisplayName,
    locale,
    labels,
  );
}

/**
 * Gera o documento HTML completo da prova no estilo A4.
 *
 * @param subjectLabel - Nome da disciplina
 * @param sanitizedContentHtml - Conteúdo HTML sanitizado (sem cabeçalho da IA)
 * @param personaName - Nome da persona usada na adaptação
 * @param locale - Código de idioma (ex: "pt-BR")
 * @param labels - Objeto com labels i18n para os campos
 * @returns String HTML completa do documento da prova
 */
export function buildExamTemplateHtml(
  subjectLabel: string,
  sanitizedContentHtml: string | string[],
  personaName: string,
  locale: string,
  labels: {
    adaptedActivity: string;
    nameField: string;
    teacherField: string;
    classField: string;
    dateField: string;
    valueField: string;
    footer: string;
    htmlTitle: string;
  },
): string {
  const safeLocale = escapeHtml(locale || "pt-BR");
  const safePersona = escapeHtml(personaName);
  const safeSubject = escapeHtml(subjectLabel);
  const safeTitle = escapeHtml(labels.htmlTitle).replace("{{persona}}", safePersona);
  const safeAdaptedActivity = escapeHtml(labels.adaptedActivity);
  const safeNameField = escapeHtml(labels.nameField);
  const safeTeacherField = escapeHtml(labels.teacherField);
  const safeClassField = escapeHtml(labels.classField);
  const safeDateField = escapeHtml(labels.dateField);
  const safeValueField = escapeHtml(labels.valueField);
  const safeFooter = escapeHtml(labels.footer);

  return `<!DOCTYPE html>
<html lang="${safeLocale}">
<head>
  <meta charset="UTF-8">
  <title>${safeTitle}</title>
  <style>
    @page {
      size: A4;
      margin: 20mm 18mm;
    }
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    body {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 12pt;
      line-height: 1.7;
      color: #111;
      background: #fff;
      max-width: 800px;
      margin: 0 auto;
      padding: 10px 20px;
    }

    .exam-header {
      border-bottom: 2px solid #333;
      padding-bottom: 12px;
      margin-bottom: 60px;
    }
    .exam-title {
      font-size: 14pt;
      font-weight: bold;
      text-align: center;
      margin-bottom: 16px;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .exam-fields {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .exam-row {
      display: flex;
      gap: 16px;
    }
    .exam-field {
      flex: 1;
      font-size: 11pt;
      border-bottom: 1px solid #999;
      padding: 4px 0;
      min-height: 28px;
    }
    .exam-field.full {
      flex: none;
      width: 100%;
    }
    .exam-field span {
      font-weight: bold;
      margin-right: 8px;
    }

    .exam-content {
      margin-top: 20px;
    }
    h1, h2, h3, h4 {
      font-weight: 700;
      margin: 1em 0 0.4em;
      line-height: 1.3;
      page-break-after: avoid;
    }
    h1 {
      font-size: 16pt;
      border-bottom: 1px solid #ccc;
      padding-bottom: 4pt;
    }
    h2 { font-size: 14pt; }
    h3 { font-size: 12pt; }
    p {
      margin: 0.6em 0;
      orphans: 3;
      widows: 3;
      text-align: justify;
    }
    ul, ol {
      margin: 0.6em 0 0.6em 1.8em;
      page-break-inside: avoid;
    }
    li {
      margin: 0.4em 0;
      line-height: 1.6;
    }
    blockquote {
      border-left: 3px solid #555;
      margin: 1em 0;
      padding: 8pt 14pt;
      background: #f5f5f5;
      font-style: italic;
      page-break-inside: avoid;
    }
    pre {
      background: #f5f5f5;
      border: 1px solid #ccc;
      border-radius: 4px;
      padding: 10pt;
      font-size: 9pt;
      font-family: "Courier New", monospace;
      white-space: pre-wrap;
      word-wrap: break-word;
      page-break-inside: avoid;
      margin: 0.8em 0;
    }
    code {
      background: #eee;
      border: 1px solid #ddd;
      border-radius: 3px;
      padding: 1px 4px;
      font-size: 10pt;
      font-family: "Courier New", monospace;
    }
    pre code {
      background: none;
      border: none;
      padding: 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 1em 0;
      page-break-inside: avoid;
    }
    th {
      background: #eee;
      border: 1px solid #aaa;
      padding: 6pt 10pt;
      text-align: left;
      font-size: 10pt;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    td {
      border: 1px solid #aaa;
      padding: 6pt 10pt;
      font-size: 11pt;
    }
    hr {
      border: none;
      border-top: 2px solid #333;
      margin: 1.5em 0;
    }
    strong { font-weight: bold; }
    em { font-style: italic; }
    img { max-width: 100%; page-break-inside: avoid; }

    .exam-content p + p {
      margin-top: 0.8em;
    }

    h2 {
      border-top: 1px solid #aaa;
      padding-top: 10pt;
      margin-top: 1.5em;
    }
    h3 {
      border-top: 1px dotted #ccc;
      padding-top: 8pt;
      margin-top: 1.2em;
    }

    .exam-footer {
      margin-top: 40px;
      padding-top: 8px;
      border-top: 1px solid #ccc;
      font-size: 8pt;
      color: #999;
      text-align: center;
    }
  </style>
</head>
<body>
  ${(Array.isArray(sanitizedContentHtml) ? sanitizedContentHtml : [sanitizedContentHtml])
    .map(
      (htmlSection, index) => `
  ${index > 0 ? '<div style="page-break-before: always;"></div>' : ""}
  <div class="exam-header">
    <div class="exam-title">${safeSubject ? safeSubject + " - " : ""}${safeAdaptedActivity}</div>
    <div class="exam-fields">
      <div class="exam-field full"><span>${safeNameField}</span></div>
      <div class="exam-field full"><span>${safeTeacherField}</span></div>
      <div class="exam-row">
        <div class="exam-field"><span>${safeClassField}</span></div>
        <div class="exam-field"><span>${safeDateField}</span>____/____/________</div>
      </div>
      <div class="exam-field full"><span>${safeValueField}</span> _____</div>
    </div>
  </div>
  <div class="exam-content">
    ${htmlSection}
  </div>
  `,
    )
    .join("")}
  <div class="exam-footer">
    ${safeFooter}
  </div>
</body>
</html>`;
}

/**
 * Prepara o conteúdo de prova para exportação no formato solicitado.
 *
 * - Para "pdf" e "html": gera HTML completo com template A4
 * - Para "txt" e "md": insere cabeçalho de texto plano
 * - Para "docx": apenas remove o cabeçalho da IA (o DOCX já é gerado pelo backend)
 *
 * @param content - Conteúdo bruto da IA
 * @param format - Formato de exportação
 * @param subjectLabel - Nome da disciplina
 * @param sanitizedContentHtml - Conteúdo HTML sanitizado (sem cabeçalho da IA)
 * @param personaName - Nome da persona
 * @param locale - Código de idioma
 * @param labels - Labels i18n
 * @returns Conteúdo formatado pronto para exportação
 */
export function prepareExamContent(
  content: string,
  format: string,
  subjectLabel: string,
  sanitizedContentHtml: string,
  personaName: string,
  locale: string,
  labels: {
    adaptedActivity: string;
    nameField: string;
    teacherField: string;
    classField: string;
    dateField: string;
    valueField: string;
    footer: string;
    htmlTitle: string;
  },
): string {
  switch (format) {
    case "pdf":
    case "html":
      return buildExamTemplateHtml(
        subjectLabel,
        sanitizedContentHtml,
        personaName,
        locale,
        labels,
      );
    case "txt":
    case "md":
      return buildExamHeaderText() + content;
    case "docx":
      return content;
    default:
      return content;
  }
}
