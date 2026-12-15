/**
 * @module web-exporters
 * @description Exportadores robustos para DOCX e PDF no browser.
 *
 * O desktop usa Rust (`docx-rs`) para gerar documentos nativos.
 * No web, precisamos de equivalentes JS que rodem no browser:
 *
 * - **DOCX**: biblioteca `docx` - gera arquivo Word real com parágrafos
 * - **PDF**: biblioteca `jspdf` - gera PDF com suporte a texto longo
 */

import {
  AlignmentType,
  Document,
  HeadingLevel,
  PageBreak,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import { jsPDF } from "jspdf";
import { cleanExportText } from "@pbl/shared/export";
import { downloadBlob } from "./download-blob";

export { downloadBlob };

function isExamHeaderLine(trimmed: string): boolean {
  const plain = trimmed.replace(/\*\*/g, "").trim();
  const lower = plain.toLowerCase();
  return (
    plain.includes("___") &&
    (lower.startsWith("nome:") ||
      lower.startsWith("professor") ||
      lower.startsWith("turma:") ||
      lower.startsWith("data:") ||
      lower.startsWith("nota:") ||
      lower.startsWith("valor:"))
  );
}

function splitQuestionPrefix(trimmed: string): [string, string] | null {
  const match = trimmed.match(
    /^(?:\*\*)?((?:Quest[ãa]o|Exerc[íi]cio|Pergunta|Atividade)\s+\d+[.:)–—-]?)(?:\*\*)?\s*(.*)$/i,
  );
  if (!match) return null;
  let label = match[1].trim();
  if (!/[.:)]$/.test(label)) label += ".";
  return [label, match[2].trim()];
}

function splitAlternativePrefix(trimmed: string): [string, string] | null {
  const match = trimmed.match(/^(?:\*\*)?([A-Ea-e]\))(?:\*\*)?\s+(.+)$/);
  if (!match) return null;
  return [match[1].toUpperCase(), match[2].trim()];
}

function looksLikeImplicitTitle(trimmed: string): boolean {
  const plain = trimmed.replace(/\*\*/g, "").replace(/`/g, "").trim();
  if (!plain || plain.length > 95) return false;
  if (
    /^[#>\-+*]/.test(trimmed) ||
    splitQuestionPrefix(trimmed) ||
    splitAlternativePrefix(trimmed)
  ) {
    return false;
  }
  return !/[.?!]$/.test(plain);
}

/**
 * Gera um arquivo DOCX a partir de texto com formatação Markdown e dispara download.
 *
 * Alinhado visualmente ao exportador Rust: cabeçalho escolar com divisória,
 * título centralizado, destaque em negrito nas questões (`Questão N.`) e nas
 * alternativas (`A)`..`E)`), espaçamento confortável e encerramento em itálico.
 */
export async function exportDocx(
  content: string,
  filename: string,
): Promise<void> {
  const lines = cleanExportText(content).split("\n");
  const paragraphs: Paragraph[] = [];

  const stripHeadingMd = (s: string) =>
    s.replace(/\*\*\*/g, "").replace(/\*\*/g, "").replace(/`/g, "").trim();

  let seenHeader = false;
  let headerClosed = false;
  let seenBodyContent = false;
  let seenQuestions = false;
  let prevWasAlternative = false;

  const pushDivider = (color = "BBBBBB", before = 80, after = 180) => {
    paragraphs.push(
      new Paragraph({
        children: [
          new TextRun({
            text: "────────────────────────────────────────────────────────────────",
            color,
            size: 16,
          }),
        ],
        spacing: { before, after },
      }),
    );
  };

  const closeHeaderIfNeeded = () => {
    if (seenHeader && !headerClosed) {
      headerClosed = true;
      pushDivider("BBBBBB", 60, 180);
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const leadingSpaces = line.length - line.trimStart().length;

    if (!trimmed) continue;

    if (isExamHeaderLine(trimmed) && !headerClosed) {
      seenHeader = true;
      paragraphs.push(
        new Paragraph({
          children: parseInlineMarkdown(trimmed),
          spacing: { before: 40, after: 60, line: 276 },
        }),
      );
      continue;
    }

    closeHeaderIfNeeded();

    if (trimmed === "--- PAGE BREAK ---") {
      seenHeader = false;
      headerClosed = false;
      seenBodyContent = false;
      seenQuestions = false;
      prevWasAlternative = false;
      paragraphs.push(new Paragraph({ children: [new PageBreak()] }));
      continue;
    }

    if (trimmed === "---" || trimmed === "___" || trimmed === "***") {
      prevWasAlternative = false;
      pushDivider("CCCCCC", 100, 100);
      continue;
    }

    if (trimmed.startsWith("# ")) {
      seenBodyContent = true;
      prevWasAlternative = false;
      paragraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: stripHeadingMd(trimmed.slice(2)),
              bold: true,
              size: 30,
            }),
          ],
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 120, after: 200 },
        }),
      );
      continue;
    }
    if (trimmed.startsWith("## ")) {
      seenBodyContent = true;
      prevWasAlternative = false;
      paragraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: stripHeadingMd(trimmed.slice(3)),
              bold: true,
              size: 26,
            }),
          ],
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 120 },
        }),
      );
      continue;
    }
    if (trimmed.startsWith("### ")) {
      seenBodyContent = true;
      prevWasAlternative = false;
      paragraphs.push(
        new Paragraph({
          children: [
            new TextRun({
              text: stripHeadingMd(trimmed.slice(4)),
              bold: true,
              size: 24,
            }),
          ],
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 200, after: 100 },
        }),
      );
      continue;
    }
    if (/^#{4,6} /.test(trimmed)) {
      seenBodyContent = true;
      prevWasAlternative = false;
      const text = stripHeadingMd(trimmed.replace(/^#{4,6} /, ""));
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text, bold: true, size: 22 })],
          spacing: { before: 160, after: 80 },
        }),
      );
      continue;
    }

    if (!seenBodyContent && seenHeader && looksLikeImplicitTitle(trimmed)) {
      seenBodyContent = true;
      prevWasAlternative = false;
      paragraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: stripHeadingMd(trimmed),
              bold: true,
              size: 30,
            }),
          ],
          heading: HeadingLevel.HEADING_1,
          spacing: { before: 80, after: 200 },
        }),
      );
      continue;
    }

    const qParts = splitQuestionPrefix(trimmed);
    if (qParts) {
      seenBodyContent = true;
      seenQuestions = true;
      prevWasAlternative = false;
      const merged = qParts[1] ? `**${qParts[0]}** ${qParts[1]}` : `**${qParts[0]}**`;
      paragraphs.push(
        new Paragraph({
          children: parseInlineMarkdown(merged),
          spacing: { before: 240, after: 100, line: 276 },
        }),
      );
      continue;
    }

    const altParts = splitAlternativePrefix(trimmed);
    if (altParts) {
      seenBodyContent = true;
      const beforeSp = prevWasAlternative ? 40 : 80;
      prevWasAlternative = true;
      paragraphs.push(
        new Paragraph({
          children: parseInlineMarkdown(`**${altParts[0]}** ${altParts[1]}`),
          indent: { left: 420 },
          spacing: { before: beforeSp, after: 50, line: 276 },
        }),
      );
      continue;
    }

    if (trimmed.startsWith("> ")) {
      seenBodyContent = true;
      prevWasAlternative = false;
      paragraphs.push(
        new Paragraph({
          children: parseInlineMarkdown(trimmed.slice(2), {
            italics: true,
            color: "555555",
          }),
          indent: { left: 720 },
          spacing: { before: 100, after: 120, line: 276 },
        }),
      );
      continue;
    }

    if (/^[-+*] /.test(trimmed) && !trimmed.startsWith("**")) {
      seenBodyContent = true;
      prevWasAlternative = false;
      const rest = trimmed.slice(2);
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: "• ", size: 24 }), ...parseInlineMarkdown(rest)],
          indent: { left: leadingSpaces >= 2 ? 720 : 360 },
          spacing: { before: 40, after: 60, line: 276 },
        }),
      );
      continue;
    }

    const olMatch = trimmed.match(/^(\d+)\. (.+)/);
    if (olMatch) {
      seenBodyContent = true;
      seenQuestions = true;
      prevWasAlternative = false;
      paragraphs.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${olMatch[1]}. `, bold: true, size: 24 }),
            ...parseInlineMarkdown(olMatch[2]),
          ],
          indent: { left: 240 },
          spacing: { before: 180, after: 80, line: 276 },
        }),
      );
      continue;
    }

    const isClosing = seenQuestions && prevWasAlternative;
    seenBodyContent = true;
    prevWasAlternative = false;
    if (isClosing) {
      pushDivider("D0D0D0", 200, 80);
      paragraphs.push(
        new Paragraph({
          children: parseInlineMarkdown(trimmed, {
            italics: true,
            color: "555555",
          }),
          spacing: { before: 60, after: 100, line: 276 },
        }),
      );
    } else {
      paragraphs.push(
        new Paragraph({
          children: parseInlineMarkdown(trimmed),
          spacing: { before: 60, after: 140, line: 276 },
        }),
      );
    }
  }

  const doc = new Document({
    sections: [{ children: paragraphs }],
  });

  const blob = await Packer.toBlob(doc);
  downloadBlob(blob, filename || "pbl-adaptacao.docx");
}

/** Parseia **bold**, *italic*, ***ambos*** e remove crases literais para TextRun[] do docx */
function parseInlineMarkdown(
  text: string,
  base: { italics?: boolean; color?: string } = {},
): TextRun[] {
  const cleaned = text.replace(/`([^`]+)`/g, "$1");
  const runs: TextRun[] = [];
  let remaining = cleaned;

  const makeRun = (t: string, opts: { bold?: boolean; italics?: boolean } = {}) =>
    new TextRun({
      text: t,
      size: 24,
      bold: opts.bold,
      italics: opts.italics || base.italics,
      color: base.color,
    });

  while (remaining.length > 0) {
    const starIdx = remaining.indexOf("*");
    if (starIdx === -1) {
      runs.push(makeRun(remaining));
      break;
    }

    if (starIdx > 0) {
      runs.push(makeRun(remaining.slice(0, starIdx)));
    }
    remaining = remaining.slice(starIdx);

    let stars = 0;
    while (remaining[stars] === "*") stars++;
    remaining = remaining.slice(stars);

    const closing = stars >= 3 ? "***" : stars === 2 ? "**" : "*";
    const end = remaining.indexOf(closing);
    if (end !== -1) {
      runs.push(
        makeRun(remaining.slice(0, end), {
          bold: closing.length >= 2,
          italics: closing.length === 1 || closing.length >= 3,
        }),
      );
      remaining = remaining.slice(end + closing.length);
    } else {
      runs.push(makeRun("*".repeat(stars)));
    }
  }

  return runs;
}

/**
 * Gera um arquivo PDF a partir de texto e dispara download.
 *
 * Usa jsPDF com quebra automática de linhas e paginação.
 * Fonte padrão: Helvetica 12pt.
 */
export function exportPdf(content: string, filename: string): void {
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 20;
  const maxWidth = pageWidth - margin * 2;
  const lineHeight = 6;
  let y = margin;

  pdf.setFont("helvetica");
  pdf.setFontSize(12);

  const sanitized = cleanExportText(content).replace(/`([^`\n]+)`/g, "$1");
  const lines = pdf.splitTextToSize(sanitized, maxWidth);

  for (const line of lines) {
    if (y + lineHeight > pageHeight - margin) {
      pdf.addPage();
      y = margin;
    }
    pdf.text(line, margin, y);
    y += lineHeight;
  }

  pdf.save(filename || "pbl-adaptacao.pdf");
}
