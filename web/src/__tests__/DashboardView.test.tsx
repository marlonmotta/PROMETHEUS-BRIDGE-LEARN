/**
 * Testes de componente para DashboardView.
 *
 * Cobre: renderização, seleção de persona, textarea, botão "Adaptar Conteúdo"
 * (habilitado/desabilitado), estado de carregamento, importação condicional,
 * exibição de resultado, selectors de assunto e dificuldade, callbacks de
 * favorito e salvamento.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import DashboardView from "@pbl/shared/components/views/DashboardView";
import type { Persona, Settings } from "@pbl/shared/constants";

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

function makePersona(id: string, name: string): Persona {
  return {
    meta: { id, display_name: name },
    character: { universe: "Teste", role: "professor" },
    _source: "bundled",
  };
}

const persona = makePersona("naruto", "Naruto Uzumaki");

function renderDashboard(overrides = {}) {
  const props = {
    personas: [persona],
    selectedPersona: null,
    favorites: new Set<string>(),
    content: "",
    subject: "general",
    difficulty: "moderate",
    result: "",
    generating: false,
    settings: defaultSettings,
    onSelectPersona: vi.fn(),
    onToggleFavorite: vi.fn(),
    onContentChange: vi.fn(),
    onSubjectChange: vi.fn(),
    onDifficultyChange: vi.fn(),
    onGenerate: vi.fn(),
    onSaveHistory: vi.fn(),
    ...overrides,
  };
  render(<DashboardView {...props} />);
  return props;
}

describe("DashboardView", () => {
  it("renderiza a persona Naruto no seletor", () => {
    renderDashboard();
    expect(screen.getByText("Naruto")).toBeInTheDocument();
  });

  it("exibe label 'Conteúdo educacional'", () => {
    renderDashboard();
    const matches = screen.getAllByText(/Conteúdo educacional/i);
    expect(matches.length).toBeGreaterThan(0);
  });

  it("dispara onContentChange ao digitar no textarea", () => {
    const { onContentChange } = renderDashboard();
    const textarea = screen.getByPlaceholderText(/Cole ou digite/i);
    fireEvent.change(textarea, { target: { value: "Fotossíntese" } });
    expect(onContentChange).toHaveBeenCalledWith("Fotossíntese");
  });

  it("dispara onSelectPersona ao clicar em uma persona", () => {
    const { onSelectPersona } = renderDashboard();
    const allBtns = screen.getAllByRole("button");
    const personaBtn = allBtns.find((b) =>
      b.textContent?.includes("Naruto")
    );
    if (personaBtn) fireEvent.click(personaBtn);
    expect(onSelectPersona).toHaveBeenCalledWith(persona);
  });

  it("botão 'Adaptar Conteúdo' está desabilitado sem persona selecionada", () => {
    renderDashboard({ selectedPersona: null, content: "texto" });
    const btn = screen.getByRole("button", { name: /Adaptar Conteúdo/i });
    expect(btn).toBeDisabled();
  });

  it("botão 'Adaptar Conteúdo' está desabilitado sem conteúdo", () => {
    renderDashboard({ selectedPersona: persona, content: "" });
    const btn = screen.getByRole("button", { name: /Adaptar Conteúdo/i });
    expect(btn).toBeDisabled();
  });

  it("botão 'Adaptar Conteúdo' está habilitado com persona e conteúdo", () => {
    renderDashboard({ selectedPersona: persona, content: "Fotossíntese" });
    const btn = screen.getByRole("button", { name: /Adaptar Conteúdo/i });
    expect(btn).not.toBeDisabled();
  });

  it("dispara onGenerate ao clicar em 'Adaptar Conteúdo'", () => {
    const { onGenerate } = renderDashboard({
      selectedPersona: persona,
      content: "Fotossíntese",
    });
    fireEvent.click(screen.getByRole("button", { name: /Adaptar Conteúdo/i }));
    expect(onGenerate).toHaveBeenCalledOnce();
  });

  it("exibe 'Adaptando...' durante generating=true", () => {
    renderDashboard({
      generating: true,
      selectedPersona: persona,
      content: "texto",
    });
    expect(screen.getByText(/Adaptando/i)).toBeInTheDocument();
  });

  it("botão 'Importar arquivo' NÃO aparece sem onImportFile", () => {
    renderDashboard();
    expect(screen.queryByText(/Importar arquivo/i)).not.toBeInTheDocument();
  });

  it("botão 'Importar arquivo' aparece com onImportFile", () => {
    renderDashboard({ onImportFile: vi.fn() });
    expect(screen.getByText(/Importar arquivo/i)).toBeInTheDocument();
  });

  it("exibe resultado quando result está preenchido", () => {
    renderDashboard({ result: "Resultado adaptado pelo Naruto" });
    expect(
      screen.getByText("Resultado adaptado pelo Naruto")
    ).toBeInTheDocument();
  });

  it("dispara onSubjectChange ao selecionar assunto", () => {
    const { onSubjectChange } = renderDashboard();
    const subjectSelects = screen.getAllByRole("combobox");
    const subjectSelect = subjectSelects[0];
    fireEvent.click(subjectSelect);
    fireEvent.click(screen.getByRole("option", { name: "Matemática" }));
    expect(onSubjectChange).toHaveBeenCalledWith("math");
  });

  it("dispara onDifficultyChange ao selecionar dificuldade", () => {
    const { onDifficultyChange } = renderDashboard();
    const selectElements = screen.getAllByRole("combobox");
    const difficultySelect = selectElements[1];
    fireEvent.click(difficultySelect);
    fireEvent.click(screen.getByRole("option", { name: /Avançado/i }));
    expect(onDifficultyChange).toHaveBeenCalledWith("avancado");
  });

  it("exibe botão de favorito no painel de detalhes da persona", () => {
    renderDashboard({ selectedPersona: persona, favorites: new Set<string>() });
    expect(screen.getByLabelText(/Adicionar aos favoritos/i)).toBeInTheDocument();
  });

  it("clicar no favorito dispara onToggleFavorite", () => {
    const { onToggleFavorite } = renderDashboard({
      selectedPersona: persona,
      favorites: new Set<string>(),
    });
    const favBtn = screen.getByLabelText(/Adicionar aos favoritos/i);
    fireEvent.click(favBtn);
    expect(onToggleFavorite).toHaveBeenCalledWith("naruto");
  });

  it("botão salvar histórico visível após resultado", () => {
    renderDashboard({ result: "resultado adaptado", selectedPersona: persona });
    expect(screen.getByText(/salvar/i)).toBeInTheDocument();
  });

  it("clicar em salvar histórico dispara onSaveHistory", () => {
    const { onSaveHistory } = renderDashboard({
      result: "resultado adaptado",
      selectedPersona: persona,
      resultSaved: false,
    });
    const saveBtn = screen.getByText(/salvar/i);
    fireEvent.click(saveBtn);
    expect(onSaveHistory).toHaveBeenCalledOnce();
  });

  it("botão salvar fica desabilitado após salvamento (resultSaved=true)", () => {
    renderDashboard({
      result: "resultado adaptado",
      selectedPersona: persona,
      resultSaved: true,
    });
    const saveBtn = screen.getByRole("button", { name: /Salvo/i });
    expect(saveBtn).toBeDisabled();
  });

  it("exibe mensagem quando lista de personas está vazia", () => {
    renderDashboard({ personas: [] });
    expect(screen.getByText(/Nenhum personagem disponível/i)).toBeInTheDocument();
  });

  it("botão de copiar resultado está visível", () => {
    renderDashboard({ result: "resultado adaptado", selectedPersona: persona });
    expect(screen.getByText(/copiar/i)).toBeInTheDocument();
  });

  it("exibe placeholder quando não há resultado", () => {
    renderDashboard({ result: "" });
    expect(screen.getByText(/Selecione um personagem/i)).toBeInTheDocument();
  });

  it("exibe guia do modo manual quando mode='manual' e há resultado", () => {
    renderDashboard({
      settings: { ...defaultSettings, mode: "manual" },
      result: "Prompt pronto",
      selectedPersona: persona,
    });
    expect(screen.getByText(/Copiar pedido pronto/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ChatGPT/i })).toBeInTheDocument();
  });
});
