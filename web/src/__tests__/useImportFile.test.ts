/**
 * @file useImportFile.test.ts
 * @description Testes para o hook useImportFile (web).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useImportFile } from "../hooks/useImportFile";
import { DEFAULT_SETTINGS } from "@pbl/shared/constants";
import type { AppAction } from "@pbl/shared/appReducer";

const mockExtractTextFromFile = vi.fn();
const mockExtractTextFromImage = vi.fn();
const mockOpenFilePicker = vi.fn();
const mockIsImageFile = vi.fn();

vi.mock("@pbl/shared/import", () => ({
  openFilePicker: (...args: unknown[]) => mockOpenFilePicker(...args),
  isImageFile: (...args: unknown[]) => mockIsImageFile(...args),
  extractTextFromFile: (...args: unknown[]) => mockExtractTextFromFile(...args),
  extractTextFromImage: (...args: unknown[]) => mockExtractTextFromImage(...args),
}));

describe("useImportFile", () => {
  let dispatch: import("react").Dispatch<AppAction> & ReturnType<typeof vi.fn>;

  beforeEach(() => {
    dispatch = vi.fn() as any;
    vi.clearAllMocks();
  });

  it("retorna handleImportFile como função", () => {
    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );
    expect(typeof result.current.handleImportFile).toBe("function");
  });

  it("mantém referência estável entre renders", () => {
    const { result, rerender } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );
    const firstRef = result.current.handleImportFile;
    rerender();
    expect(result.current.handleImportFile).toBe(firstRef);
  });

  it("não faz nada quando nenhum arquivo é selecionado", async () => {
    mockOpenFilePicker.mockResolvedValue(null);

    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(dispatch).not.toHaveBeenCalled();
    expect(mockExtractTextFromFile).not.toHaveBeenCalled();
    expect(mockExtractTextFromImage).not.toHaveBeenCalled();
  });

  it("extrai texto de arquivo .txt e dispara SET_CONTENT", async () => {
    const fakeFile = new File(["conteúdo do arquivo"], "prova.txt", { type: "text/plain" });
    mockOpenFilePicker.mockResolvedValue(fakeFile);
    mockIsImageFile.mockReturnValue(false);
    mockExtractTextFromFile.mockResolvedValue("texto extraído do documento");

    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_CONTENT",
      content: "texto extraído do documento",
    });
  });

  it("extrai texto de arquivo .md e dispara SET_CONTENT", async () => {
    const fakeFile = new File(["# Markdown\nconteúdo"], "aula.md", { type: "text/markdown" });
    mockOpenFilePicker.mockResolvedValue(fakeFile);
    mockIsImageFile.mockReturnValue(false);
    mockExtractTextFromFile.mockResolvedValue("# Markdown convertido");

    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(dispatch).toHaveBeenCalledWith({
      type: "SET_CONTENT",
      content: "# Markdown convertido",
    });
  });

  it("em caso de erro na extração de documento, dispara conteúdo com mensagem de erro", async () => {
    const fakeFile = new File(["binário"], "corrompido.docx", {});
    mockOpenFilePicker.mockResolvedValue(fakeFile);
    mockIsImageFile.mockReturnValue(false);
    mockExtractTextFromFile.mockRejectedValue(new Error("formato inválido"));

    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(dispatch).toHaveBeenCalledTimes(1);
    const call = dispatch.mock.calls[0][0];
    expect(call.type).toBe("SET_CONTENT");
    expect(call.content).toContain("❌");
  });

  it("imagem dispara SET_CONTENT com loading e depois OCR", async () => {
    const fakeImage = new File(["imagem"], "foto.jpg", { type: "image/jpeg" });
    mockOpenFilePicker.mockResolvedValue(fakeImage);
    mockIsImageFile.mockReturnValue(true);
    mockExtractTextFromImage.mockResolvedValue("texto da imagem via OCR");

    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[0][0]).toMatchObject({
      type: "SET_CONTENT",
      content: expect.stringContaining("⏳"),
    });
    expect(dispatch.mock.calls[1][0]).toEqual({
      type: "SET_CONTENT",
      content: "texto da imagem via OCR",
    });
  });

  it("erro no OCR de imagem dispara mensagem de erro", async () => {
    const fakeImage = new File(["imagem"], "foto.png", { type: "image/png" });
    mockOpenFilePicker.mockResolvedValue(fakeImage);
    mockIsImageFile.mockReturnValue(true);
    mockExtractTextFromImage.mockRejectedValue(new Error("API key inválida"));

    const { result } = renderHook(() =>
      useImportFile({ settings: DEFAULT_SETTINGS, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(dispatch.mock.calls[1][0]).toMatchObject({
      type: "SET_CONTENT",
      content: expect.stringContaining("❌"),
    });
  });

  it("passa settings.provider e apiKey para extractTextFromImage", async () => {
    const fakeImage = new File(["img"], "scan.webp", { type: "image/webp" });
    mockOpenFilePicker.mockResolvedValue(fakeImage);
    mockIsImageFile.mockReturnValue(true);
    mockExtractTextFromImage.mockResolvedValue("ocr ok");

    const settings = {
      ...DEFAULT_SETTINGS,
      provider: "gemini",
      apiKey: "sk-gemini-123",
    };

    const { result } = renderHook(() =>
      useImportFile({ settings, dispatch }),
    );

    await act(async () => {
      await result.current.handleImportFile();
    });

    expect(mockExtractTextFromImage).toHaveBeenCalledWith(
      fakeImage,
      "gemini",
      "sk-gemini-123",
      expect.any(String),
    );
  });
});
