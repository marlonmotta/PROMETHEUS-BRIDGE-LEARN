/**
 * Testes de componente para SettingsView.
 *
 * Cobre: renderização do formulário, label de plataforma,
 * seção de histórico, botão de salvar, modais de confirmação e callbacks.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SettingsView from "@pbl/shared/components/views/SettingsView";
import type { Settings } from "@pbl/shared/constants";

const defaultSettings: Settings = {
  provider: "openai",
  model: "gpt-5.4",
  apiKey: "",
  mode: "online",
  outputFormat: "free",
  outputLanguage: "pt-BR",
  ollamaModel: "",
  ollamaUrl: "http://localhost:11434",
  interfaceLanguage: "pt-BR",
};

function renderSettings(overrides = {}) {
  const props = {
    settings: defaultSettings,
    onSave: vi.fn(),
    history: [],
    onDeleteHistory: vi.fn(),
    onClearHistory: vi.fn(),
    ...overrides,
  };
  render(<SettingsView {...props} />);
  return props;
}

describe("SettingsView", () => {
  it("renderiza o título de configurações", () => {
    renderSettings();
    expect(screen.getByRole("heading", { name: /configurações/i })).toBeInTheDocument();
  });

  it("exibe 'Web' como plataforma por padrão", () => {
    renderSettings();
    expect(screen.getByText("Web")).toBeInTheDocument();
  });

  it("exibe 'Desktop' quando platform='Desktop'", () => {
    renderSettings({ platform: "Desktop" });
    expect(screen.getByText("Desktop")).toBeInTheDocument();
  });

  it("botão salvar está presente", () => {
    renderSettings();
    expect(screen.getByRole("button", { name: /salvar/i })).toBeInTheDocument();
  });

  it("exibe seção de histórico", () => {
    renderSettings();
    expect(screen.getByText(/Histórico de Adaptações/i)).toBeInTheDocument();
  });

  it("exibe mensagem quando histórico está vazio", () => {
    renderSettings({ history: [] });
    expect(
      screen.getByText(/Nenhuma adaptação salva/i)
    ).toBeInTheDocument();
  });

  it("exibe a seção de provider quando modo é online", () => {
    renderSettings({ settings: { ...defaultSettings, mode: "online" } });
    expect(screen.getByText("Online (API)")).toBeInTheDocument();
  });

  it("exibe itens do histórico com nome da persona e data", () => {
    const historyItem = {
      date: "2025-01-15",
      persona: "Naruto Uzumaki",
      subject: "math",
      content: "conteúdo original",
      result: "resultado adaptado",
    };
    renderSettings({ history: [historyItem] });

    expect(screen.getByText("Naruto Uzumaki")).toBeInTheDocument();
    expect(screen.getByText(/2025-01-15/)).toBeInTheDocument();
  });

  it("clicar no X de item do histórico chama onDeleteHistory", async () => {
    const onDeleteHistory = vi.fn();
    const historyItem = {
      date: "2025-01-01",
      persona: "Naruto",
      subject: "math",
      content: "conteúdo",
      result: "resultado",
    };
    renderSettings({ onDeleteHistory, history: [historyItem] });

    // O item do histórico tem um botão com o ícone X
    const historySection = screen.getByText("Naruto").closest('[class*="flex items-center justify-between"]');
    expect(historySection).toBeTruthy();
    if (historySection) {
      const deleteBtn = historySection.querySelector("button");
      expect(deleteBtn).toBeTruthy();
      if (deleteBtn) {
        fireEvent.click(deleteBtn);
        expect(onDeleteHistory).toHaveBeenCalledWith(0);
      }
    }
  });

  it("onDownloadLogs aparece quando prop é fornecida", () => {
    const onDownloadLogs = vi.fn();
    renderSettings({ onDownloadLogs });

    expect(screen.getByText(/baixar log/i)).toBeInTheDocument();
  });

  it("exibe seção de idioma da interface", () => {
    renderSettings();
    expect(screen.getByText(/idioma da interface/i)).toBeInTheDocument();
  });

  it("o botão salvar chama onSave com as configurações atuais", () => {
    const onSave = vi.fn();
    renderSettings({ onSave });

    fireEvent.click(screen.getByRole("button", { name: /salvar/i }));

    expect(onSave).toHaveBeenCalledOnce();
    expect(onSave.mock.calls[0][0]).toMatchObject({
      provider: "openai",
      mode: "online",
      outputFormat: "free",
      outputLanguage: "pt-BR",
    });
  });
});
