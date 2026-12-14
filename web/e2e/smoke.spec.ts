import { expect, test, type Page } from "@playwright/test";

const MOCK_MANIFEST = {
  version: 1,
  personas: ["fictional/goku.json", "real/albert-einstein.json"],
};

const MOCK_PERSONAS: Record<string, object> = {
  "fictional/goku.json": {
    meta: {
      id: "goku",
      display_name: "Goku — Guerreiro Saiyajin",
      category: "fictional",
      tags: ["anime", "dragon-ball"],
      target_age_range: "all",
    },
    character: {
      universe: "Dragon Ball",
      role: "Guerreiro Saiyajin",
    },
    prompts: {
      system_prompt: "Voce e o Goku ensinando com analogias de treino.",
      rewrite_instruction: "Adapte usando o universo Dragon Ball.",
    },
  },
  "real/albert-einstein.json": {
    meta: {
      id: "albert-einstein",
      display_name: "Albert Einstein — Fisico Teorico",
      category: "real",
      tags: ["ciencia", "fisica"],
      target_age_range: "12+",
    },
    character: {
      universe: "Ciencia",
      role: "Fisico Teorico",
    },
    prompts: {
      system_prompt: "Voce e Albert Einstein explicando com experimentos mentais.",
      rewrite_instruction: "Adapte com clareza cientifica.",
    },
  },
};

async function mockPersonasNetwork(page: Page) {
  await page.route(/\/personas\/manifest\.json$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_MANIFEST),
    });
  });

  await page.route(/\/personas\/(fictional|real)\/[^/]+\.json$/, async (route) => {
    const url = route.request().url();
    const match = url.match(/\/personas\/((?:fictional|real)\/[^/]+\.json)$/);
    const key = match?.[1];
    const persona = key ? MOCK_PERSONAS[key] : undefined;
    if (!persona) {
      await route.fulfill({ status: 404, body: "Not found" });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(persona),
    });
  });

  // Evita chamadas reais a avatares externos durante E2E
  await page.route(/\/personas\/avatars\//, async (route) => {
    await route.fulfill({ status: 404, body: "" });
  });
}

test.describe("PBL Web — Fluxos E2E criticos", () => {
  test("renderiza Landing e navega para o Web App", async ({ page }) => {
    await mockPersonasNetwork(page);
    await page.goto("/");

    await expect(page.locator("h1").first()).toBeVisible();

    // Clica no CTA principal para abrir /app
    await page.locator('a[href="/app"]').first().click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText("Bem-vindo ao PBL")).toBeVisible();
  });

  test("executa fluxo completo de adaptacao em Modo Manual", async ({ page }) => {
    await mockPersonasNetwork(page);
    await page.goto("/app");

    await expect(page.getByText("Bem-vindo ao PBL")).toBeVisible();

    // Abre tela de adaptacao
    await page.getByRole("button", { name: /Nova Adaptação/i }).first().click();

    // Verifica persona mockada carregada e usa exemplo pronto
    await expect(page.getByText(/Goku/i).first()).toBeVisible();
    await page.getByRole("button", { name: /Usar exemplo/i }).click();

    // Gera prompt no Modo Manual
    const adaptBtn = page.getByRole("button", { name: /Adaptar Conteúdo/i });
    await expect(adaptBtn).toBeEnabled();
    await adaptBtn.click();

    // Resultado manual deve exibir guia e acao de copiar pedido pronto
    await expect(page.getByRole("button", { name: /Copiar pedido pronto/i })).toBeVisible();
  });

  test("alterna para tema claro e persiste apos reload em /app", async ({ page }) => {
    await mockPersonasNetwork(page);
    await page.goto("/app");

    await page.getByRole("button", { name: /Configurações/i }).first().click();
    await page.getByRole("button", { name: /^Claro$/i }).click();
    await page.getByRole("button", { name: /Salvar configurações/i }).click();

    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    // Recarrega a rota SPA e confirma que /theme-init.js + app preservam o tema claro
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.getByText("Bem-vindo ao PBL")).toBeVisible();
  });

  test("renderiza pagina Sobre e rota 404 com retorno ao inicio", async ({ page }) => {
    await page.goto("/sobre");
    await expect(page.locator("h1").first()).toBeVisible();

    await page.goto("/rota-inexistente-pbl");
    await expect(page.getByRole("heading", { name: /Página não encontrada/i })).toBeVisible();
    await page.getByRole("link", { name: /Voltar para o início/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
