/**
 * @file accessibility.test.tsx
 * @description Testes de acessibilidade para componentes da UI.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Sidebar from "@/components/app/Sidebar";
import ToastContainer, { toast } from "@pbl/shared/components/Toast";
import { act } from "react";

describe("Accessibilidade - Sidebar", () => {
  function renderSidebar(props = {}) {
    const defaultProps = {
      view: "home" as const,
      setView: vi.fn(),
      hasPersona: false,
      hasResult: false,
      ...props,
    };
    return render(
      <MemoryRouter>
        <Sidebar {...defaultProps} />
      </MemoryRouter>,
    );
  }

  it("aside principal tem role navigation", () => {
    renderSidebar();
    const navs = screen.getAllByRole("navigation");
    expect(navs.length).toBeGreaterThan(0);
  });

  it("nav principal tem aria-label descritivo", () => {
    renderSidebar();
    const navs = screen.getAllByRole("navigation");
    expect(navs[0]).toHaveAttribute("aria-label");
  });

  it("itens de navegação são acessíveis via role button", () => {
    renderSidebar();
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThanOrEqual(5);
  });

  it("logo tem atributo title para acessibilidade", () => {
    renderSidebar();
    const logoLink = screen.getByTitle("Voltar para Home");
    expect(logoLink).toBeInTheDocument();
  });
});

describe("Accessibilidade - Toast", () => {
  it("toast de erro tem role alert", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Erro de acessibilidade", "error");
    });
    const alertEl = await screen.findByText("Erro de acessibilidade");
    expect(alertEl.closest("[role='alert']")).toBeInTheDocument();
  });

  it("toast de sucesso tem role status", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Sucesso acessível", "success");
    });
    const statusEl = await screen.findByText("Sucesso acessível");
    expect(statusEl.closest("[role='status']")).toBeInTheDocument();
  });
});
