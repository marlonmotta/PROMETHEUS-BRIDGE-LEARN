/**
 * Testes de componente para SettingsView.
 *
 * Cobre: renderização em 3 abas (Geral, Inteligência Artificial, Dados e Sobre),
 * alternância de tema claro, label de plataforma, resumo de histórico,
 * botão de salvar, barra de alterações pendentes e callbacks.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SettingsView from "@pbl/shared/components/views/SettingsView";
import type { Settings } from "@pbl/shared/constants";
import { clearCachedModels, type ProviderModel } from "@pbl/shared/models";

beforeEach(() => {
  sessionStorage.clear();
  clearCachedModels();
});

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

  it("busca modelos automaticamente ao colar API key válida e permite pesquisar no ModelPicker", async () => {
    const dynamicModels: ProviderModel[] = [
      { id: "gpt-6-preview", name: "GPT-6 Preview", provider: "openai", contextWindow: 256000 },
      { id: "gpt-5.4", name: "GPT-5.4", provider: "openai", contextWindow: 128000 },
      { id: "whisper-1", name: "whisper-1", provider: "openai" },
    ];
    const onListModels = vi.fn().mockResolvedValue(dynamicModels);

    renderSettings({ onListModels });
    fireEvent.click(screen.getByRole("tab", { name: /inteligência artificial/i }));

    const keyInput = screen.getByPlaceholderText("sk-...");
    fireEvent.change(keyInput, {
      target: { value: "sk-proj-validkey1234567890abcdef" },
    });

    await waitFor(
      () => {
        expect(onListModels).toHaveBeenCalledWith(
          "openai",
          "sk-proj-validkey1234567890abcdef",
        );
      },
      { timeout: 2000 },
    );

    // whisper-1 deve ter sido filtrado -> 2 modelos disponíveis
    expect(await screen.findByText(/Chave válida · 2 modelo/i)).toBeInTheDocument();

    // Abre o ModelPicker e busca pelo novo modelo
    const modelCombobox = screen.getByRole("combobox", { name: /modelo de ia/i });
    fireEvent.click(modelCombobox);

    const searchInput = screen.getByPlaceholderText(/buscar por nome ou id/i);
    fireEvent.change(searchInput, { target: { value: "gpt-6" } });

    const option = await screen.findByRole("option", { name: /GPT-6 Preview/i });
    fireEvent.click(option);

    expect(modelCombobox).toHaveTextContent("GPT-6 Preview");
  });

  it("exibe aviso de chave inválida quando a API retorna 401/AUTH_ERROR", async () => {
    const onListModels = vi
      .fn()
      .mockRejectedValue(new Error("AUTH_ERROR: HTTP 401 do OpenAI"));

    renderSettings({ onListModels });
    fireEvent.click(screen.getByRole("tab", { name: /inteligência artificial/i }));

    fireEvent.change(screen.getByPlaceholderText("sk-..."), {
      target: { value: "sk-proj-invalidkey1234567890" },
    });

    expect(
      await screen.findByText(/Chave inválida ou sem permissão/i, {}, { timeout: 2000 }),
    ).toBeInTheDocument();
  });

  it("sugere trocar de provedor quando o prefixo da chave pertence a outra distribuidora", () => {
    renderSettings({ settings: { ...defaultSettings, provider: "openai" } });
    fireEvent.click(screen.getByRole("tab", { name: /inteligência artificial/i }));

    fireEvent.change(screen.getByPlaceholderText("sk-..."), {
      target: { value: "sk-ant-api03-1234567890abcdef" },
    });

    expect(screen.getByText(/Esta chave parece ser de Anthropic/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Trocar para Anthropic/i }));
    expect(screen.queryByText(/Esta chave parece ser de Anthropic/i)).not.toBeInTheDocument();
  });

  it("carrega modelos instalados do Ollama quando ollamaOnline é true", async () => {
    const ollamaModels: ProviderModel[] = [
      { id: "llama3.2:latest", name: "llama3.2:latest (3B)", provider: "ollama", sizeBytes: 2_147_483_648 },
    ];
    const onListModels = vi.fn().mockResolvedValue(ollamaModels);

    renderSettings({
      settings: { ...defaultSettings, mode: "offline", ollamaModel: "llama3.2:latest" },
      ollamaOnline: true,
      onListModels,
    });
    fireEvent.click(screen.getByRole("tab", { name: /inteligência artificial/i }));

    await waitFor(
      () => {
        expect(onListModels).toHaveBeenCalledWith("ollama", "", "http://localhost:11434");
      },
      { timeout: 2000 },
    );

    expect(await screen.findByText(/1 modelo\(s\) instalado\(s\) no Ollama/i)).toBeInTheDocument();
  });

  it("executa mini teste de conexão na nuvem exibindo sucesso e erro amigável", async () => {
    const onTestConnection = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, latencyMs: 312, model: "gemini-2.5-flash" })
      .mockRejectedValueOnce(
        new Error(
          "Erro 429 do Gemini: este modelo não tem cota gratuita ativa na sua conta.",
        ),
      );

    renderSettings({
      settings: {
        ...defaultSettings,
        provider: "gemini",
        model: "gemini-2.5-flash",
        apiKey: "AIzaSyValidKey1234567890",
      },
      onTestConnection,
    });
    fireEvent.click(screen.getByRole("tab", { name: /inteligência artificial/i }));

    const testBtn = screen.getByRole("button", { name: /testar conexão/i });
    fireEvent.click(testBtn);

    expect(
      await screen.findByText(/Conexão OK com gemini-2\.5-flash \(312 ms\)/i),
    ).toBeInTheDocument();
    expect(onTestConnection).toHaveBeenCalledWith({
      mode: "online",
      provider: "gemini",
      apiKey: "AIzaSyValidKey1234567890",
      model: "gemini-2.5-flash",
      ollamaUrl: undefined,
    });

    fireEvent.click(testBtn);
    expect(await screen.findByRole("alert")).toHaveTextContent(/cota gratuita/i);
  });
});
