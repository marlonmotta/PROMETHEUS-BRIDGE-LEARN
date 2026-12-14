/**
 * @file examTemplate.test.ts
 * @description Testes de segurança (XSS) e formatação para examTemplate.ts.
 */

import { describe, it, expect } from "vitest";
import { buildExamHtml, buildExamTemplateHtml, stripExamHeader } from "@pbl/shared/examTemplate";

const baseLabels = {
  adaptedActivity: "Atividade Adaptada",
  nameField: "Nome:",
  teacherField: "Professor(a):",
  classField: "Turma:",
  dateField: "Data:",
  valueField: "Valor:",
  footer: "Gerado por PBL",
  htmlTitle: "Prova - {{persona}}",
};

describe("examTemplate - proteção contra XSS", () => {
  it("escapa HTML malicioso em personaName, subjectLabel e locale", () => {
    const html = buildExamTemplateHtml(
      '<img src=x onerror="alert(1)">',
      "<p>Conteúdo seguro</p>",
      "</title><script>alert('xss')</script>",
      'pt-BR" onload="alert(2)',
      baseLabels,
    );

    expect(html).not.toContain("<script>");
    expect(html).not.toContain('onerror="alert(1)"');
    expect(html).not.toContain('onload="alert(2)"');
    expect(html).toContain("&lt;/title&gt;&lt;script&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  it("buildExamHtml sanitiza scripts no conteúdo markdown e escapa metadados", () => {
    const html = buildExamHtml(
      "Olá <script>evil()</script> **mundo**",
      "Matemática <script>",
      "<b>Persona</b>",
      "pt-BR",
      baseLabels,
    );

    expect(html).not.toContain("<script>");
    expect(html).toContain("<strong>mundo</strong>");
    expect(html).toContain("&lt;b&gt;Persona&lt;/b&gt;");
  });

  it("stripExamHeader remove cabeçalho duplicado preservando enunciado", () => {
    const raw =
      "MATEMÁTICA - AVALIAÇÃO ADAPTADA\nNome: _____\nProfessor(a): ____\n---\n1) Calcule 2 + 2.";
    expect(stripExamHeader(raw)).toBe("1) Calcule 2 + 2.");
  });
});
