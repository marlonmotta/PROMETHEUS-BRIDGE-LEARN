/**
 * Testes unitários do módulo shared/import.
 *
 * Testa a lógica de importação de arquivos (documentos e imagens)
 * que é compartilhada entre web e desktop.
 *
 * Princípios:
 * - Testa funções puras sem mock (isImageFile)
 * - Testa extração de texto com File mockado
 * - Testa routing de OCR por provider com fetch mockado
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  isImageFile,
  extractTextFromFile,
  imageToBase64,
  extractTextFromImage,
} from "@pbl/shared/import";

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── isImageFile ──────────────────────────────────────────────────────────────

describe("isImageFile", () => {
  it("reconhece extensões de imagem válidas", () => {
    expect(isImageFile("foto.jpg")).toBe(true);
    expect(isImageFile("foto.jpeg")).toBe(true);
    expect(isImageFile("imagem.png")).toBe(true);
    expect(isImageFile("avatar.webp")).toBe(true);
    expect(isImageFile("animacao.gif")).toBe(true);
  });

  it("rejeita extensões de documento", () => {
    expect(isImageFile("aula.txt")).toBe(false);
    expect(isImageFile("plano.docx")).toBe(false);
    expect(isImageFile("resumo.pdf")).toBe(false);
    expect(isImageFile("planilha.md")).toBe(false);
  });

  it("lida com nomes sem extensão", () => {
    expect(isImageFile("semextensao")).toBe(false);
  });

  it("é case-insensitive na extensão (lowercase)", () => {
    // A implementação converte para lowercase
    expect(isImageFile("FOTO.JPG")).toBe(true);
    expect(isImageFile("Imagem.PNG")).toBe(true);
  });
});

// ─── extractTextFromFile ──────────────────────────────────────────────────────

describe("extractTextFromFile", () => {
  /** Helper: cria um File mockado com conteúdo texto */
  function mockTextFile(name: string, content: string): File {
    return new File([content], name, { type: "text/plain" });
  }

  it("extrai texto de arquivo .txt", async () => {
    const file = mockTextFile("aula.txt", "Conteúdo da aula de matemática");
    const text = await extractTextFromFile(file);
    expect(text).toBe("Conteúdo da aula de matemática");
  });

  it("extrai texto de arquivo .md", async () => {
    const file = mockTextFile("plano.md", "# Plano de Aula\n\nConteúdo...");
    const text = await extractTextFromFile(file);
    expect(text).toBe("# Plano de Aula\n\nConteúdo...");
  });

  it("rejeita formato não suportado com mensagem clara", async () => {
    const file = mockTextFile("planilha.xlsx", "dados");
    await expect(extractTextFromFile(file)).rejects.toThrow(/não suportado/i);
  });

  it("preserva encoding UTF-8 (acentos, emojis)", async () => {
    const content = "Matemática: integração ∫ e derivação ∂. Nota: 📝";
    const file = mockTextFile("aula.txt", content);
    const text = await extractTextFromFile(file);
    expect(text).toBe(content);
  });
});

// ─── imageToBase64 ───────────────────────────────────────────────────────────

describe("imageToBase64", () => {
  it("converte arquivo de imagem para data URL base64", async () => {
    const imageContent = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG header
    const file = new File([imageContent], "test.png", { type: "image/png" });

    const result = await imageToBase64(file);
    expect(result).toMatch(/^data:image\/png;base64,/);
  });
});

// ─── extractTextFromImage ───────────────────────────────────────────────────

describe("extractTextFromImage", () => {
  const fakeImage = new File([new Uint8Array([0xff, 0xd8])], "prova.jpg", {
    type: "image/jpeg",
  });

  it("roteia para OpenAI Vision por padrão", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "Texto extraído da prova" } }],
      }),
    } as Response);

    const result = await extractTextFromImage(fakeImage, "openai", "sk-test", "gpt-5.4");
    expect(result).toBe("Texto extraído da prova");

    // Verifica que foi para o endpoint OpenAI
    expect(fetchSpy.mock.calls[0][0]).toContain("openai.com");
  });

  it("roteia para Gemini Vision quando provider é gemini", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "Texto via Gemini" }] } }],
      }),
    } as Response);

    const result = await extractTextFromImage(fakeImage, "gemini", "AIza-test", "gemini-2.0-flash");
    expect(result).toBe("Texto via Gemini");
    expect(fetchSpy.mock.calls[0][0]).toContain("googleapis.com");
  });

  it("roteia para Anthropic Vision quando provider é anthropic", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        content: [{ text: "Texto via Claude" }],
      }),
    } as Response);

    const result = await extractTextFromImage(fakeImage, "anthropic", "sk-ant", "claude-3-5-sonnet-20241022");
    expect(result).toBe("Texto via Claude");
    expect(fetchSpy.mock.calls[0][0]).toContain("anthropic.com");
  });

  it("usa OpenRouter endpoint quando provider é openrouter", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: "via OpenRouter" } }],
      }),
    } as Response);

    await extractTextFromImage(fakeImage, "openrouter", "sk-or", "gpt-5.4");
    expect(fetchSpy.mock.calls[0][0]).toContain("openrouter.ai");
  });

  it("lança erro quando API retorna status não-OK", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Unauthorized",
    } as Response);

    await expect(
      extractTextFromImage(fakeImage, "openai", "bad-key", "gpt-5.4"),
    ).rejects.toThrow("401");
  });

  it("lança erro quando resposta é vazia (sem texto extraído)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "" } }] }),
    } as Response);

    await expect(
      extractTextFromImage(fakeImage, "openai", "sk-test", "gpt-5.4"),
    ).rejects.toThrow(/vazia/i);
  });
});

/** Monta um ZIP válido com Central Directory e Data Descriptor (compressedSize = 0 no Local Header) */
function makeStoredZipWithDataDescriptor(filename: string, content: string): ArrayBuffer {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(filename);
  const dataBytes = enc.encode(content);

  // Local file header (30 + nameLen) com bit 3 setado e compressedSize = 0
  const lhLen = 30 + nameBytes.length;
  const cdOffset = lhLen + dataBytes.length;
  const cdLen = 46 + nameBytes.length;
  const eocdLen = 22;

  const buf = new ArrayBuffer(cdOffset + cdLen + eocdLen);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  // Local File Header
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(6, 0x0008, true); // bit 3: Data Descriptor
  view.setUint16(8, 0, true); // stored
  view.setUint32(18, 0, true); // compressedSize = 0 no Local Header (como Word/LibreOffice)
  view.setUint32(22, 0, true);
  view.setUint16(26, nameBytes.length, true);
  bytes.set(nameBytes, 30);
  bytes.set(dataBytes, lhLen);

  // Central Directory Header (com tamanho real)
  view.setUint32(cdOffset, 0x02014b50, true);
  view.setUint16(cdOffset + 8, 0x0008, true);
  view.setUint16(cdOffset + 10, 0, true); // stored
  view.setUint32(cdOffset + 20, dataBytes.length, true);
  view.setUint32(cdOffset + 24, dataBytes.length, true);
  view.setUint16(cdOffset + 28, nameBytes.length, true);
  view.setUint32(cdOffset + 42, 0, true); // localHeaderOffset
  bytes.set(nameBytes, cdOffset + 46);

  // End of Central Directory (EOCD)
  const eocd = cdOffset + cdLen;
  view.setUint32(eocd, 0x06054b50, true);
  view.setUint16(eocd + 8, 1, true);
  view.setUint16(eocd + 10, 1, true);
  view.setUint32(eocd + 12, cdLen, true);
  view.setUint32(eocd + 16, cdOffset, true);

  return buf;
}

describe("extractTextFromFile - ZIP Data Descriptor e entidades XML", () => {
  it("extrai DOCX cujo Local Header tem compressedSize = 0 (Word/Google Docs)", async () => {
    const xml =
      '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Questão 1: 3 &lt; 5 &amp; 2 &gt; 1</w:t></w:r></w:p></w:body></w:document>';
    const zipBuf = makeStoredZipWithDataDescriptor("word/document.xml", xml);
    const file = new File([zipBuf], "prova.docx");
    const text = await extractTextFromFile(file);
    expect(text).toContain("Questão 1: 3 < 5 & 2 > 1");
  });

  it("extrai ODT decodificando entidades XML", async () => {
    const xml =
      '<office:document-content><office:body><text:p>A &amp; B &lt; C</text:p></office:body></office:document-content>';
    const zipBuf = makeStoredZipWithDataDescriptor("content.xml", xml);
    const file = new File([zipBuf], "atividade.odt");
    const text = await extractTextFromFile(file);
    expect(text).toBe("A & B < C");
  });
});
