/**
 * Testes de componente para SettingsView.
 *
 * Cobre: renderização em 3 abas (Geral, Inteligência Artificial, Dados e Sobre),
 * alternância de tema claro, label de plataforma, resumo de histórico,
 * botão de salvar, barra de alterações pendentes e callbacks.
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
  it("renderiza o título de configurações e as 3 abas", () => {
    renderSettings();
    expect(screen.getByRole("heading", { name: /configurações/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /geral/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /inteligência artificial/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /dados e sobre/i })).toBeInTheDocument();
  });

  it("exibe 'Web' como plataforma por padrão na aba Dados e Sobre", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /dados e sobre/i }));
    expect(screen.getByText("Web")).toBeInTheDocument();
  });

  it("exibe 'Desktop' quando platform='Desktop'", () => {
    renderSettings({ platform: "Desktop" });
    fireEvent.click(screen.getByRole("tab", { name: /dados e sobre/i }));
    expect(screen.getByText("Desktop")).toBeInTheDocument();
  });

  it("botão salvar está presente", () => {
    renderSettings();
    expect(screen.getByRole("button", { name: /salvar/i })).toBeInTheDocument();
  });

  it("exibe resumo do histórico na aba Dados e Sobre", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: /dados e sobre/i }));
    expect(screen.getByText(/Histórico de Adaptações/i)).toBeInTheDocument();
    expect(screen.getByText(/Nenhuma adaptação salva/i)).toBeInTheDocument();
  });

  it("exibe contagem de atividades e permite limpar histórico na aba Dados e Sobre", () => {
    const onClearHistory = vi.fn();
    const historyItem = {
      date: "2025-01-15",
      persona: "Naruto Uzumaki",
      subject: "Matemática",
      content: "conteúdo original",
      result: "resultado adaptado",
    };
    renderSettings({ history: [historyItem], onClearHistory });
    fireEvent.click(screen.getByRole("tab", { name: /dados e sobre/i }));

    expect(screen.getByText(/1 atividade/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /limpar histórico/i }));

    const dialog = screen.getByRole("dialog");
    const confirmBtn = dialog.querySelectorAll("button")[1];
    fireEvent.click(confirmBtn);
    expect(onClearHistory).toHaveBeenCalledOnce();
  });

  it("exibe a seção de IA na nuvem quando modo é online na aba Inteligência Artificial", () => {
    renderSettings({ settings: { ...defaultSettings, mode: "online" } });
    fireEvent.click(screen.getByRole("tab", { name: /inteligência artificial/i }));
    expect(screen.getByText(/Automático na Nuvem/i)).toBeInTheDocument();
    expect(screen.getByText(/Serviço de IA na Nuvem/i)).toBeInTheDocument();
  });

  it("onDownloadLogs aparece quando prop é fornecida na aba Dados e Sobre", () => {
    const onDownloadLogs = vi.fn();
    renderSettings({ onDownloadLogs });
    fireEvent.click(screen.getByRole("tab", { name: /dados e sobre/i }));
    expect(screen.getByText(/baixar log/i)).toBeInTheDocument();
  });

  it("exibe seção de idioma da interface na aba Geral", () => {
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

  it("permite alternar para o modo claro aplicando e salvando o tema", () => {
    const onSave = vi.fn();
    renderSettings({ onSave });

    const lightRadio = screen.getByRole("radio", { name: /claro/i });
    fireEvent.click(lightRadio);

    expect(document.documentElement.dataset.theme).toBe("light");
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ theme: "light" }),
    );
  });
});
