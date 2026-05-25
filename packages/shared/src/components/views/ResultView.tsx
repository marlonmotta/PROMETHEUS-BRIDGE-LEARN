/**
 * @module ResultView
 * @description Tela de exibição do resultado da adaptação pedagógica.
 *
 * Renderiza o conteúdo gerado pela IA em dois modos:
 * - **Manual**: exibe os blocos de prompt para cópia manual pelo professor
 * - **IA**: renderiza o markdown gerado como HTML formatado
 *
 * ## Segurança
 *
 * O HTML renderizado passa obrigatoriamente pelo DOMPurify para prevenir
 * ataques XSS. A resposta da IA pode conter scripts maliciosos (intencionais
 * ou injetados via prompt injection), e sem sanitização eles teriam acesso
 * total ao contexto Tauri (sistema de arquivos, rede, etc.).
 *
 * ## Exportação
 *
 * Suporta exportação em 5 formatos: TXT, MD, HTML, DOCX (via backend Rust)
 * e PDF (via html2pdf.js com template estilo prova escolar).
 */

import { memo } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  getSubjects,
  getDifficulties,
  MODEL_PLACEHOLDERS,
  type Persona,
  type Settings,
} from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import { toast } from "@pbl/shared/components/Toast";
import { useI18n } from "@pbl/shared/i18n";
import {
  stripExamHeader,
  buildExamHeaderText,
  buildExamTemplateHtml,
} from "@pbl/shared/examTemplate";

// Configuração do parser de markdown
marked.setOptions({ breaks: true, gfm: true });

interface Props {
  /** Texto do resultado gerado pela IA */
  result: string;
  /** Prompt completo montado (para modo manual) */
  fullPrompt: string;
  /** Persona que gerou o resultado */
  selectedPersona: Persona | null;
  /** Configurações globais de IA */
  settings: Settings;
  /** Slug da disciplina selecionada */
  subject: string;
  /** Nível de dificuldade selecionado */
  difficulty: string;
  /** Callback para salvar no histórico */
  onSaveHistory: () => void;
  /** Callback para iniciar nova adaptação */
  onNewAdaptation: () => void;
}

export default memo(function ResultView({
  result,
  fullPrompt,
  selectedPersona,
  settings,
  subject,
  difficulty,
  onSaveHistory,
  onNewAdaptation,
}: Props) {
  const { t, locale } = useI18n();
  const isManual = settings.mode === "manual";
  const subjectLabel = getSubjects(t)[subject] || subject;
  const diffLabel = getDifficulties(t)[difficulty] || difficulty;
  const aiLabel =
    settings.mode === "offline"
      ? t("dashboard.aiModeOllama", { model: settings.ollamaModel })
      : settings.mode === "online"
        ? `${settings.provider} / ${settings.model || MODEL_PLACEHOLDERS[settings.provider] || ""}`
        : t("dashboard.aiModeManual");

  /**
   * Copia texto para a área de transferência.
   * Usa a Clipboard API moderna com fallback para `execCommand("copy")`
   * em browsers mais antigos (ex: WebView do Tauri em sistemas legados).
   */
  function copy(text: string) {
    navigator.clipboard.writeText(text).catch(() => {
      const el = document.createElement("textarea");
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    });
    toast(t("result.copiedToClipboard"), "success");
  }

  /**
   * Remove emojis do texto para impressão limpa de prova escolar.
   * Emojis não renderizam bem em PDFs e são inadequados para documentos formais.
   */
  function stripEmojis(text: string): string {
    return (
      text
        // Remove emojis pictográficos (carinhas, animais, objetos)
        .replace(/\p{Extended_Pictographic}/gu, "")
        // Remove variação de estilo (transforma dígito em keycap: 1️⃣)
        .replace(/[\u{FE0F}\u{FE0E}]/gu, "")
        // Remove combining enclosing keycap (faz o quadrado ao redor do dígito)
        .replace(/\u{20E3}/gu, "")
        // Remove modificadores de pele e ZWJ
        .replace(/[\u{1F3FB}-\u{1F3FF}\u{200D}]/gu, "")
        // Remove variation selectors suplementares
        .replace(/[\u{E0020}-\u{E007F}]/gu, "")
        // Limpa espaços horizontais extras (preservando quebras de linha)
        .replace(/[^\S\n]{2,}/g, " ")
    );
  }

  /**
   * Gera o HTML da prova formatada, removendo o cabeçalho gerado pela IA
   * (para evitar duplicação) e aplicando o template oficial.
   */
  function buildExamTemplate(markdownContent: string): string {
    const cleanContent = stripEmojis(markdownContent);
    const stripped = stripExamHeader(cleanContent);
    let parsedHtml: string;
    try {
      parsedHtml = marked.parse(stripped) as string;
    } catch {
      parsedHtml = `<pre>${stripped}</pre>`;
    }
    const sanitizedHtml = DOMPurify.sanitize(parsedHtml);
    const personaName = selectedPersona?.meta?.display_name || "Persona";

    return buildExamTemplateHtml(
      subjectLabel,
      sanitizedHtml,
      personaName,
      locale,
      {
        adaptedActivity: t("exam.adaptedActivity"),
        nameField: t("exam.nameField"),
        teacherField: t("exam.teacherField"),
        classField: t("exam.classField"),
        dateField: t("exam.dateField"),
        valueField: t("exam.valueField"),
        footer: t("exam.footer"),
        htmlTitle: t("exam.htmlTitle", { persona: personaName }),
      },
    );
  }

  /**
   * Exporta o resultado para download via browser.
   * Usa Blob + anchor download (sem dependência de backend).
   */
  const isExamFormat = settings.outputFormat === "exam";

  async function exportAs(format: string) {
    const text = result || fullPrompt;
    if (!text) return;

    try {
      let content = text;
      let mime = "text/plain";
      let ext = format;

      if (isExamFormat && (format === "pdf" || format === "html")) {
        content = buildExamTemplate(text);
        mime = "text/html";
        ext = "html";
        if (format === "pdf") {
          toast(t("result.pdfHint"), "info");
        }
      } else if (isExamFormat && (format === "txt" || format === "md")) {
        content = buildExamHeaderText() + text;
        mime = format === "md" ? "text/markdown" : "text/plain";
      } else if (format === "pdf") {
        // PDF sempre usa template de prova com cabecalho (Nome, Professor, Turma, Data)
        // independente do outputFormat, pois PDF e usado para imprimir material de aula
        content = buildExamTemplate(text);
        mime = "text/html";
        ext = "html";
        toast(t("result.pdfHint"), "info");
      } else if (format === "html") {
        let parsedHtml: string;
        try {
          parsedHtml = marked.parse(text) as string;
        } catch {
          parsedHtml = `<pre>${text}</pre>`;
        }
        const sanitizedHtml = DOMPurify.sanitize(parsedHtml);
        content = `<!DOCTYPE html><html lang="${locale}"><head><meta charset="UTF-8"><title>${t("exam.htmlTitleSimple")}</title></head><body><div style="font-family:sans-serif;max-width:800px;margin:40px auto;line-height:1.8">${sanitizedHtml}</div></body></html>`;
        mime = "text/html";
      } else if (format === "md") {
        mime = "text/markdown";
      }

      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `adaptacao-pbl.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast(t("result.fileSaved", { format: format.toUpperCase() }), "success");
    } catch (e) {
      toast(`${t("result.fileError", { format: format.toUpperCase() })}: ${e}`, "error");
    }
  }

  /**
   * Renderiza o markdown do resultado como HTML sanitizado.
   * Envolvido em try/catch pois markdown malformado pode causar exceção no parser.
   */
  function renderSanitizedMarkdown(markdownText: string): string {
    try {
      const rawHtml = marked.parse(markdownText) as string;
      return DOMPurify.sanitize(rawHtml);
    } catch {
      // Fallback: exibe texto raw se o parser falhar
      return DOMPurify.sanitize(`<pre>${markdownText}</pre>`);
    }
  }

  return (
    <section id="print-area">
      <div className="mb-8 no-print">
        <h1 className="text-[28px] font-bold text-txt mb-1.5">{t("result.title")}</h1>
        <p className="text-sm text-txt-2">
          {t("result.subtitle")}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 mb-5 no-print">
        <span className="bg-accent/12 border border-accent/20 text-accent text-[10px] px-2 py-0.5 rounded-full">
          {selectedPersona?.meta?.display_name}
        </span>
        <span className="bg-accent/12 border border-accent/20 text-accent text-[10px] px-2 py-0.5 rounded-full">
          {subjectLabel}
        </span>
        <span className="bg-accent/12 border border-accent/20 text-accent text-[10px] px-2 py-0.5 rounded-full">
          {diffLabel}
        </span>
      </div>

      {/* Modo manual: exibe blocos de prompt para cópia */}
      {isManual && (
        <div>
          <Block
            title={t("result.systemPrompt")}
            text={selectedPersona?.prompts?.system_prompt || ""}
            onCopy={copy}
          />
          <Block
            title={t("result.fullInstruction")}
            text={fullPrompt}
            onCopy={copy}
          />
          <p className="text-xs text-txt-3 py-2.5 flex items-center gap-1.5">
            <Icon name="info" size={14} className="text-txt-3 shrink-0" />
            {t("result.manualHint")}
          </p>
        </div>
      )}

      {/* Modo IA: renderiza markdown sanitizado */}
      {!isManual && (
        <div>
          <div className="flex items-center justify-between mb-3 no-print">
            <button
              onClick={() => copy(result)}
              className="inline-flex items-center gap-1.5 text-[13px] text-txt-2 border border-border rounded-sm px-3 py-1.5 hover:bg-bg-3 transition-colors"
            >
              <Icon name="copy" size={14} /> {t("result.copyText")}
            </button>
            <span className="text-xs text-txt-3">{t("result.generatedBy")}: {aiLabel}</span>
          </div>
          <div
            className="prose bg-bg-2 border border-border rounded p-7 text-[15px] leading-relaxed text-txt"
            dangerouslySetInnerHTML={{
              __html: renderSanitizedMarkdown(result),
            }}
          />
        </div>
      )}

      {/* Barra de exportação */}
      <div className="flex items-center gap-2.5 flex-wrap my-4 no-print">
        <span className="text-xs text-txt-2 font-medium">{t("result.export")}:</span>
        {["txt", "md", "html", "docx"].map((f) => (
          <button
            key={f}
            onClick={() => exportAs(f)}
            className="text-[12px] text-txt border border-border rounded-sm px-3 py-1.5 bg-bg-3 hover:border-accent transition-colors uppercase"
          >
            {f}
          </button>
        ))}
        <button
          onClick={() => exportAs("pdf")}
          className="inline-flex items-center gap-1.5 text-[12px] text-txt border border-border rounded-sm px-3 py-1.5 bg-bg-3 hover:border-accent transition-colors"
        >
          <Icon name="print" size={13} /> PDF
        </button>
      </div>

      {/* Ações do resultado */}
      <div className="flex items-center gap-2.5 flex-wrap no-print">
        <button
          onClick={onSaveHistory}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-gold text-[#0d0d0d] font-semibold text-[13px] hover:bg-gold-2 transition-colors"
        >
          <Icon name="save" size={15} /> {t("result.saveHistory")}
        </button>
        <button
          onClick={onNewAdaptation}
          className="inline-flex items-center gap-1.5 text-[13px] text-txt-2 border border-border rounded-sm px-4 py-2.5 hover:bg-bg-3 transition-colors"
        >
          <Icon name="refresh" size={14} /> {t("result.newAdaptation")}
        </button>
      </div>
    </section>
  );
});

/**
 * Bloco de texto copiável, usado no modo manual para exibir prompts.
 *
 * Renderiza o texto em um `<pre>` com scroll vertical e um botão de cópia
 * no cabeçalho. Limitado a 320px de altura para manter a usabilidade.
 */
function Block({
  title,
  text,
  onCopy,
}: {
  title: string;
  text: string;
  onCopy: (t: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="bg-bg-2 border border-border rounded mb-5 overflow-hidden">
      <div className="flex justify-between items-center px-4 py-3 border-b border-border text-xs text-txt-2 uppercase tracking-wider">
        <span>{title}</span>
        <button
          onClick={() => onCopy(text)}
          className="inline-flex items-center gap-1.5 text-[12px] text-txt border border-border rounded-sm px-2 py-1 hover:bg-bg-3 transition-colors"
        >
          <Icon name="copy" size={12} /> {t("dashboard.copy")}
        </button>
      </div>
      <pre className="p-4 text-[13px] leading-relaxed text-txt whitespace-pre-wrap wrap-break-word max-h-80 overflow-y-auto">
        {text}
      </pre>
    </div>
  );
}
