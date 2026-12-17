/**
 * @file pages.test.tsx
 * @description Testes para páginas estáticas (Landing, About).
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

describe("Landing", () => {
  it("renderiza a página de landing sem erro", async () => {
    const { default: Landing } = await import("../pages/Landing");
    const { container } = render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    expect(container.innerHTML.length).toBeGreaterThan(0);
  });

  it("contém link para o app", async () => {
    const { default: Landing } = await import("../pages/Landing");
    const { container } = render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    const links = container.querySelectorAll("a");
    const appLink = Array.from(links).find(
      (link) => link.getAttribute("href") === "/app",
    );
    expect(appLink).toBeTruthy();
  });

  it("contém headline principal com o nome do projeto", async () => {
    const { default: Landing } = await import("../pages/Landing");
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toBeInTheDocument();
    expect(heading.textContent?.length).toBeGreaterThan(0);
  });

  it("contém chamada para ação de acessar o app", async () => {
    const { default: Landing } = await import("../pages/Landing");
    render(
      <MemoryRouter>
        <Landing />
      </MemoryRouter>,
    );
    const ctaButtons = screen.getAllByRole("link", { name: /acessar|começar|experimentar/i });
    expect(ctaButtons.length).toBeGreaterThan(0);
  });
});

describe("About", () => {
  it("renderiza a página about sem erro", async () => {
    const { default: About } = await import("../pages/About");
    const { container } = render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    );
    expect(container.innerHTML.length).toBeGreaterThan(0);
  });

  it("contém título da página", async () => {
    const { default: About } = await import("../pages/About");
    render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    );
    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading).toBeInTheDocument();
  });

  it("contém link para o GitHub do projeto", async () => {
    const { default: About } = await import("../pages/About");
    render(
      <MemoryRouter>
        <About />
      </MemoryRouter>,
    );
    const links = screen.getAllByRole("link");
    const githubLink = links.find(
      (link) => link.getAttribute("href")?.includes("github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN"),
    );
    expect(githubLink).toBeTruthy();
  });
});
