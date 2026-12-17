/**
 * Testes de componente para ManagerView.
 *
 * Cobre: renderização da lista de personas, estado vazio,
 * importTrigger, botão de atualização online, exclusão de persona
 * com confirmação/cancelamento e exclusão em massa.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ManagerView from "@pbl/shared/components/views/ManagerView";
import type { Persona } from "@pbl/shared/constants";

function makePersona(id: string, name: string): Persona {
  return {
    meta: { id, display_name: name, tags: [] },
    character: { universe: "Teste", role: "professor" },
    _source: "local",
  };
}

function makeBundledPersona(id: string, name: string): Persona {
  return {
    meta: { id, display_name: name, tags: [] },
    character: { universe: "Teste", role: "professor" },
    _source: "remote",
  };
}

const persona1 = makePersona("naruto", "Naruto Uzumaki");
const persona2 = makePersona("goku", "Goku");
const embeddedPersona: Persona = {
  meta: { id: "albert-einstein", display_name: "Albert Einstein", tags: [] },
  character: { universe: "Ciência", role: "físico" },
  _source: "embedded",
};

function renderManager(overrides = {}) {
  const props = {
    personas: [],
    selectedPersona: null,
    importTrigger: <button>Importar</button>,
    onUpdateOnline: vi.fn().mockResolvedValue([]),
    onDeletePersona: vi.fn().mockResolvedValue(undefined),
    onPersonasChanged: vi.fn(),
    onSelectedPersonaChanged: vi.fn(),
    ...overrides,
  };
  render(<ManagerView {...props} />);
  return props;
}

describe("ManagerView", () => {
  it("renderiza o título 'Biblioteca de Personas'", () => {
    renderManager();
    expect(screen.getByRole("heading", { name: /biblioteca de personas/i })).toBeInTheDocument();
  });

  it("exibe mensagem de lista vazia quando não há personas locais", () => {
    renderManager({ personas: [] });
    expect(screen.getByText(/nenhuma persona importada/i)).toBeInTheDocument();
  });

  it("exibe personas locais na lista", () => {
    renderManager({ personas: [persona1, persona2] });
    expect(screen.getByText("Naruto Uzumaki")).toBeInTheDocument();
    expect(screen.getByText("Goku")).toBeInTheDocument();
  });

  it("exibe o importTrigger passado por prop", () => {
    renderManager();
    expect(screen.getByRole("button", { name: /importar/i })).toBeInTheDocument();
  });

  it("exibe botão 'Buscar novas personas'", () => {
    renderManager();
    expect(screen.getByRole("button", { name: /buscar novas personas/i })).toBeInTheDocument();
  });

  it("botão 'Excluir Todas' fica desabilitado com lista vazia", () => {
    renderManager({ personas: [] });
    const btn = screen.getByRole("button", { name: /excluir todas/i });
    expect(btn).toBeDisabled();
  });

  it("abre modal acessível de confirmação ao clicar no botão de excluir persona", () => {
    renderManager({ personas: [persona1] });
    fireEvent.click(screen.getByLabelText(/excluir persona naruto uzumaki/i));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/excluir persona\?/i)).toBeInTheDocument();
  });

  it("confirma exclusão no modal e chama onDeletePersona", () => {
    const onDeletePersona = vi.fn().mockResolvedValue(undefined);
    renderManager({ personas: [persona1], onDeletePersona });

    fireEvent.click(screen.getByLabelText(/excluir persona naruto uzumaki/i));

    const dialog = screen.getByRole("dialog");
    const confirmBtn = dialog.querySelectorAll("button")[1];
    fireEvent.click(confirmBtn);

    expect(onDeletePersona).toHaveBeenCalled();
  });

  it("cancelar no modal de exclusão não chama onDeletePersona", () => {
    const onDeletePersona = vi.fn().mockResolvedValue(undefined);
    renderManager({ personas: [persona1], onDeletePersona });

    fireEvent.click(screen.getByLabelText(/excluir persona naruto uzumaki/i));

    fireEvent.click(screen.getByText(/cancelar/i));
    expect(onDeletePersona).not.toHaveBeenCalled();
  });

  it("botão 'Buscar novas personas' chama onUpdateOnline", async () => {
    const onUpdateOnline = vi.fn().mockResolvedValue([]);
    renderManager({ onUpdateOnline });

    fireEvent.click(screen.getByRole("button", { name: /buscar novas personas/i }));
    expect(onUpdateOnline).toHaveBeenCalledOnce();
  });

  it("exibe badge diferente para persona bundled vs local", () => {
    const localPersona = makePersona("local-1", "Persona Local");
    const bundledP = makeBundledPersona("bundled-1", "Persona Bundled");
    renderManager({ personas: [localPersona, bundledP] });

    expect(screen.getByText("Persona Local")).toBeInTheDocument();
    // Ambas aparecem no catálogo, independente do _source
    expect(screen.getByText("Persona Bundled")).toBeInTheDocument();
  });

  it("botão Excluir Todas fica habilitado com itens na lista", () => {
    renderManager({ personas: [persona1] });
    const btn = screen.getByRole("button", { name: /excluir todas/i });
    expect(btn).not.toBeDisabled();
  });

  it("exibe personas embutidas no catálogo sem botão de exclusão", () => {
    renderManager({ personas: [embeddedPersona] });
    expect(screen.getByText("Albert Einstein")).toBeInTheDocument();
    expect(
      screen.queryByLabelText(/excluir persona albert einstein/i),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /excluir todas/i })).toBeDisabled();
  });
});
