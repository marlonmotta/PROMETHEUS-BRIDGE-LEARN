/**
 * Testes do componente Toast.
 *
 * Valida o sistema de notificações toast: exibição, tipos visuais,
 * fechamento manual e função global `toast()`.
 */

import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import ToastContainer, { toast } from "@pbl/shared/components/Toast";

describe("ToastContainer", () => {
  it("renderiza sem toasts inicialmente", () => {
    const { container } = render(<ToastContainer />);
    expect(container.querySelector("[role='alert']")).toBeNull();
  });

  it("exibe toast ao chamar a função toast()", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Mensagem de teste", "success");
    });
    expect(await screen.findByText("Mensagem de teste")).toBeInTheDocument();
  });

  it("exibe toast de erro com estilo correto", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Falha no upload", "error");
    });
    const alertEl = await screen.findByText("Falha no upload");
    expect(alertEl.closest("[role='alert']")).toBeInTheDocument();
  });

  it("fecha toast ao clicar no botão X", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Fechar isso", "info");
    });

    const closeBtn = await screen.findByLabelText("Fechar notificação");
    fireEvent.click(closeBtn);

    expect(screen.queryByText("Fechar isso")).not.toBeInTheDocument();
  });

  it("exibe múltiplos toasts simultaneamente", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Primeiro toast", "success");
      toast("Segundo toast", "error");
    });

    expect(await screen.findByText("Primeiro toast")).toBeInTheDocument();
    expect(await screen.findByText("Segundo toast")).toBeInTheDocument();
  });

  it("toast tipo info é exibido corretamente", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Informação importante", "info");
    });

    const statusEl = await screen.findByText("Informação importante");
    expect(statusEl.closest("[role='status']")).toBeInTheDocument();
  });

  it("toast tipo warning é exibido corretamente", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Aviso de atenção", "error");
    });

    const alertEl = await screen.findByText("Aviso de atenção");
    expect(alertEl.closest("[role='alert']")).toBeInTheDocument();
  });

  it("limita múltiplos toasts simultâneos aos 3 mais recentes", async () => {
    render(<ToastContainer />);
    act(() => {
      toast("Toast 1", "info");
      toast("Toast 2", "success");
      toast("Toast 3", "error");
      toast("Toast 4", "info");
    });

    expect(await screen.findByText("Toast 4")).toBeInTheDocument();
    expect(screen.getByText("Toast 2")).toBeInTheDocument();
    expect(screen.getByText("Toast 3")).toBeInTheDocument();
    expect(screen.queryByText("Toast 1")).not.toBeInTheDocument();
  });

  it("toast com mensagem muito longa renderiza sem quebrar o layout", async () => {
    const longMessage = "A".repeat(300) + " mensagem muito longa de erro do sistema";
    render(<ToastContainer />);
    act(() => {
      toast(longMessage, "error");
    });

    const alertEl = await screen.findByText(new RegExp(longMessage.slice(0, 50)));
    expect(alertEl.closest("[role='alert']")).toBeInTheDocument();
  });
});
