/**
 * Testes unitários do módulo shared/export.
 *
 * Testa o parser markdown→HTML e o routing de exportação
 * para diferentes formatos (txt, md, html, docx, pdf).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanExportText, convertLatexToReadable, stripEmojis, webExportFile } from "@pbl/shared/export";

let capturedBlob: Blob | undefined;

beforeEach(() => {
  capturedBlob = undefined;
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    capturedBlob = blob as Blob;
    return "blob:fake-url";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

// ─── webExportFile: formatos texto ──────────────────────────────────────────

describe("webExportFile - TXT/MD", () => {
  it("exporta TXT com conteúdo exato", async () => {
    webExportFile("Conteúdo da aula de matemática", "txt");
    expect(capturedBlob).toBeDefined();
    const text = await capturedBlob!.text();
    expect(text).toBe("Conteúdo da aula de matemática");
  });

  it("exporta MD com conteúdo exato", async () => {
    webExportFile("# Título\n\nConteúdo...", "md");
    expect(capturedBlob).toBeDefined();
    const text = await capturedBlob!.text();
    expect(text).toContain("# Título");
  });

  it("MIME type correto para TXT", async () => {
    webExportFile("conteúdo", "txt");
    expect(capturedBlob?.type).toContain("text/plain");
  });

  it("MIME type correto para MD", async () => {
    webExportFile("conteúdo", "md");
    expect(capturedBlob?.type).toContain("text/markdown");
  });
});

// ─── webExportFile: HTML com parser markdown ─────────────────────────────────

describe("webExportFile - HTML", () => {
  it("converte heading # para <h1>", async () => {
    webExportFile("# Minha Aula", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<h1>Minha Aula</h1>");
  });

  it("converte heading ## para <h2>", async () => {
    webExportFile("## Subtítulo", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<h2>Subtítulo</h2>");
  });

  it("converte **bold** para <strong>", async () => {
    webExportFile("Texto **negrito** aqui", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<strong>negrito</strong>");
  });

  it("converte *italic* para <em>", async () => {
    webExportFile("Texto *itálico* aqui", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<em>itálico</em>");
  });

  it("converte separador --- para <hr>", async () => {
    webExportFile("Acima\n---\nAbaixo", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<hr>");
  });

  it("converte lista não ordenada (- item)", async () => {
    webExportFile("- Item A\n- Item B", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<ul>");
    expect(text).toContain("<li>Item A</li>");
    expect(text).toContain("<li>Item B</li>");
  });

  it("converte lista ordenada (1. item)", async () => {
    webExportFile("1. Primeiro\n2. Segundo", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<ol>");
    expect(text).toContain("<li>Primeiro</li>");
  });

  it("converte blockquote (> citação)", async () => {
    webExportFile("> Citação importante", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<blockquote>Citação importante</blockquote>");
  });

  it("escapa HTML perigoso (XSS prevention)", async () => {
    webExportFile('<script>alert("xss")</script>', "html");
    const text = await capturedBlob!.text();
    expect(text).not.toContain("<script>");
    expect(text).toContain("&lt;script&gt;");
  });

  it("gera documento HTML completo com DOCTYPE", async () => {
    webExportFile("Conteúdo", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<!DOCTYPE html>");
    expect(text).toContain('<html lang="pt-BR">');
    expect(text).toContain("<style>");
  });
});

// ─── webExportFile: formato desconhecido ─────────────────────────────────────

describe("webExportFile - edge cases", () => {
  it("formato desconhecido não lança erro (warn silencioso)", () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => webExportFile("conteúdo", "xyz")).not.toThrow();
    expect(spy).toHaveBeenCalled();
  });

  it("DOCX exporta como texto com aviso (fallback)", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    webExportFile("conteúdo do docx", "docx");
    expect(capturedBlob).toBeDefined();
    const text = await capturedBlob!.text();
    expect(text).toBe("conteúdo do docx");
    expect(spy).toHaveBeenCalled();
  });

  it("converte links [texto](url) como texto com fallback", async () => {
    webExportFile("Veja [Google](https://google.com) aqui", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("[Google](https://google.com)");
  });

  it("preserva código inline `codigo` sem quebrar", async () => {
    webExportFile("Use `console.log()` para debug", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("console.log()");
  });

  it("converte headings nível 3 a 6", async () => {
    webExportFile(
      "### H3\n#### H4\n##### H5\n###### H6",
      "html",
    );
    const text = await capturedBlob!.text();
    expect(text).toContain("<h3>H3</h3>");
    expect(text).toContain("<h4>H4</h4>");
    expect(text).toContain("<h5>H5</h5>");
    expect(text).toContain("<h6>H6</h6>");
  });

  it("converte bold e itálico combinados no mesmo texto", async () => {
    webExportFile("***negrito e itálico*** combinados", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<strong><em>negrito e itálico</em></strong>");
  });

  it("converte bold dentro de item de lista", async () => {
    webExportFile("- Item com **destaque** na lista", "html");
    const text = await capturedBlob!.text();
    expect(text).toContain("<strong>destaque</strong>");
    expect(text).toContain("<li>");
  });

  it("exporta conteúdo vazio sem erro em qualquer formato", async () => {
    expect(() => webExportFile("", "txt")).not.toThrow();
    expect(() => webExportFile("", "md")).not.toThrow();
    expect(() => webExportFile("", "html")).not.toThrow();
  });

  it("exporta conteúdo com caracteres unicode e acentos", async () => {
    webExportFile("Ação: 日本語 e русский текст", "txt");
    const text = await capturedBlob!.text();
    expect(text).toContain("日本語");
    expect(text).toContain("русский");
  });

  it("remove emojis e converte LaTeX preservando valores monetários (R$) no HTML", async () => {
    const sample =
      "## 🎯 Treino 1\n\n" +
      "> **Dica:** Faça `2.500 - 1.750` de R$ 2.500.\n\n" +
      "$$\\text{Velocidade Média} = \\frac{\\text{Distância}}{\\text{Tempo}}$$";
    webExportFile(sample, "html");
    const html = await capturedBlob!.text();
    expect(html).toContain("<h2>Treino 1</h2>");
    expect(html).not.toContain("🎯");
    expect(html).not.toContain("`");
    expect(html).not.toContain("$$");
    expect(html).toContain("<strong>Dica:</strong>");
    expect(html).toContain("R$ 2.500");
    expect(html).toContain("Velocidade Média = Distância / Tempo");
  });

  // Mesmos casos do teste strip_emojis_preserva_enfase_lacunas_e_contas (export.rs)
  it.each([
    ["*Não desista! 🕷️*", "*Não desista!*"],
    ["**🎯 Missão** agora", "**Missão** agora"],
    ["Veja 🎯 **isto** e 🕷️ *aquilo*", "Veja **isto** e *aquilo*"],
    ["* 🎯 item de lista", "* item de lista"],
    ["_Vamos ⚽ _", "_Vamos_"],
    ["***Top 🔥***.", "***Top***."],
    ["- 🎯 **Meta 🎯**: ok", "- **Meta**: ok"],
    ["**Nota: *a* 🎯**", "**Nota: *a***"],
    ["**a** 🎯 **b**", "**a** **b**"],
    ["x 😀*y*", "x *y*"],
    ["*🕷️*", ""],
    ["2 * 3 ⭐ * 4", "2 * 3 * 4"],
    ["Nome: ____ 📝 ____", "Nome: ____ ____"],
    ["👨‍👩‍👧 família", "família"],
    ["🇧🇷 Brasil", "Brasil"],
  ])("stripEmojis preserva ênfase, lacunas e contas: %s", (input, expected) => {
    expect(stripEmojis(input)).toBe(expected);
  });

  it("helpers stripEmojis, convertLatexToReadable e cleanExportText funcionam corretamente", () => {
    expect(stripEmojis("📜 Pergaminho ⚡")).toBe("Pergaminho");
    expect(
      convertLatexToReadable("$$\\text{Velocidade} = \\frac{\\text{Distância}}{\\text{Tempo}}$$"),
    ).toBe("Velocidade = Distância / Tempo");
    expect(cleanExportText("  🎯 Item com R$ 200 e `15%`")).toBe("  Item com R$ 200 e `15%`");
  });
});
