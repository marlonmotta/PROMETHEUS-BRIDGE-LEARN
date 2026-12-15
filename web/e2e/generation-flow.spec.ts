/**
 * E2E Test: Fluxo critico de geracao com IA (mockada) e exportacao.
 *
 * Valida o caminho completo na interface atual:
 * - Botao adaptar desabilitado sem conteudo e habilitado apos preencher texto
 * - Geracao em modo Online (OpenAI mockado) exibindo resultado formatado
 * - Menu de exportacao exibindo formatos DOCX, PDF e MD
 * - Navegacao entre secoes (Inicio, Adaptar, Historico, Biblioteca, Configuracoes)
 */

import { test, expect, type Page } from "@playwright/test";

const MOCK_MANIFEST = {
  version: 1,
  personas: ["fictional/naruto.json"],
};

const MOCK_NARUTO = {
  meta: {
    id: "naruto",
    display_name: "Naruto Uzumaki",
    category: "fictional",
    tags: ["anime", "naruto"],
    target_age_range: "all",
  },
  character: {
    universe: "Naruto",
    role: "Ninja de Konoha",
  },
  prompts: {
    system_prompt: "Voce e Naruto Uzumaki ensinando com entusiasmo.",
    rewrite_instruction: "Adapte usando o universo ninja.",
  },
};

const MOCK_AI_RESPONSE =
  "## Fotossíntese Explicada pelo Naruto\n\nA fotossíntese é como um jutsu secreto das plantas! Dattebayo!\n\n1. As plantas absorvem luz solar\n2. Transformam CO2 e água em energia";

async function setupOnlineApp(page: Page) {
  await page.route(/\/personas\/manifest\.json$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_MANIFEST),
    });
  });

  await page.route(/\/personas\/fictional\/naruto\.json$/, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(MOCK_NARUTO),
    });
  });

  await page.route(/\/personas\/avatars\//, async (route) => {
    await route.fulfill({ status: 404, body: "" });
  });

  await page.route("**/v1/chat/completions", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        choices: [{ message: { content: MOCK_AI_RESPONSE } }],
      }),
    });
  });

  await page.route("**/v1/models", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        data: [{ id: "gpt-4o-mini" }, { id: "gpt-5.4" }],
      }),
    });
  });

  // Configura modo online com chave ficticia em sessionStorage antes de carregar /app
  await page.addInitScript(() => {
    localStorage.setItem(
      "pbl_settings",
      JSON.stringify({
        mode: "online",
        provider: "openai",
        model: "gpt-4o-mini",
        interfaceLanguage: "pt-BR",
        outputLanguage: "pt-BR",
        outputFormat: "free",
        theme: "dark",
      }),
    );
    sessionStorage.setItem("pbl_api_key", "sk-e2e-mock-only");
  });
}

test.describe("Fluxo de Geracao e Navegacao", () => {
  test("botao adaptar fica desabilitado sem conteudo e habilita ao preencher", async ({ page }) => {
    await setupOnlineApp(page);
    await page.goto("/app");

    await page.getByRole("button", { name: /Nova Adaptação/i }).first().click();
    await expect(page.getByText("1. Escolha o personagem")).toBeVisible();

    const adaptButton = page.getByRole("button", { name: /Adaptar Conteúdo/i });
    await expect(adaptButton).toBeDisabled();

    const textarea = page.getByPlaceholder(/Cole ou digite/i);
    await textarea.fill("Explicar fotossintese para o 6o ano.");
    await expect(textarea).toHaveValue(/fotossintese/);
    await expect(adaptButton).toBeEnabled();
  });

  test("gera adaptacao via API mockada e exibe opcoes de exportacao", async ({ page }) => {
    await setupOnlineApp(page);
    await page.goto("/app");

    await page.getByRole("button", { name: /Nova Adaptação/i }).first().click();
    await expect(
      page.locator('button:visible[title="Naruto Uzumaki"]').first(),
    ).toBeVisible();

    await page
      .getByPlaceholder(/Cole ou digite/i)
      .fill("Explique fotossintese em 3 passos simples.");
    await page.getByRole("button", { name: /Adaptar Conteúdo/i }).click();

    await expect(page.getByText(/Dattebayo/i)).toBeVisible({ timeout: 15_000 });

    // Abre menu de exportacao e valida formatos disponiveis
    await page.getByRole("button", { name: /^Baixar$/i }).first().click();
    await expect(page.getByRole("menuitem", { name: /Word|\.docx/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /PDF/i })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: /Markdown|\.md/i })).toBeVisible();
  });

  test("navegacao entre views principais da sidebar funciona", async ({ page }) => {
    await setupOnlineApp(page);
    await page.goto("/app");

    await page.getByRole("button", { name: /Histórico/i }).first().click();
    await expect(page.getByRole("heading", { name: /Histórico/i }).first()).toBeVisible();

    await page.getByRole("button", { name: /Biblioteca/i }).first().click();
    await expect(page.getByText(/Biblioteca de Personas/i)).toBeVisible();

    await page.getByRole("button", { name: /Configurações/i }).first().click();
    await expect(page.getByRole("heading", { name: /Configurações/i }).first()).toBeVisible();
  });
});
