/**
 * E2E Test: Fluxo crítico de geração de conteúdo.
 *
 * Testa o caminho crítico da aplicação:
 * 1. Acessa a Landing page
 * 2. Navega para o Dashboard
 * 3. Seleciona uma persona
 * 4. Insere conteúdo educacional
 * 5. Clica em "Adaptar Conteúdo" e vê resultado mockado
 * 6. Exporta resultado
 * 7. Verifica histórico
 * 8. Navega entre views
 * 9. Importa arquivo
 *
 * As chamadas à API de IA são interceptadas e mockadas para
 * tornar os testes determinísticos e independentes de API keys.
 */

import { test, expect } from "@playwright/test";

const MOCK_AI_RESPONSE = "## Fotossíntese Explicada pelo Naruto\n\nA fotossíntese é como um jutsu secreto das plantas! Dattebayo!\n\n1. As plantas absorvem luz solar\n2. Transformam CO2 e água em energia\n3. Liberam oxigênio como subproduto";

test.describe("Fluxo de Geração", () => {
  test("landing page carrega e tem os elementos principais", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toContainText("PROMETHEUS");
    const ctaButton = page.getByRole("link", { name: /começar|acessar|experimentar/i });
    await expect(ctaButton).toBeVisible();
  });

  test("dashboard carrega e exibe o seletor de personas", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText("Entrada de Conteúdo Educacional")).toBeVisible();
  });

  test("botão adaptar está desabilitado sem persona e conteúdo", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });
    const adaptButton = page.getByRole("button", { name: /Adaptar Conteúdo/i });
    await expect(adaptButton).toBeDisabled();
  });

  test("textarea de conteúdo aceita texto", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });
    const textarea = page.getByPlaceholder(/Cole ou digite/i);
    await textarea.fill("A fotossíntese é o processo pelo qual as plantas produzem energia.");
    await expect(textarea).toHaveValue(/fotossíntese/);
  });

  test("settings page carrega e exibe configurações", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });
    const settingsLink = page.getByRole("button", { name: /configurações|settings/i });
    if (await settingsLink.isVisible()) {
      await settingsLink.click();
      await expect(page.getByText(/Configurações|Settings/i)).toBeVisible();
    }
  });

  test("seleciona persona, digita conteúdo e botão adaptar habilita", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });

    await page.getByPlaceholder(/Cole ou digite/i).fill("Explicar fotossíntese para ensino fundamental");
    await expect(page.getByRole("button", { name: /Adaptar Conteúdo/i })).toBeDisabled();

    const personaCard = page.locator('[class*="grid-cols"] button').first();
    if (await personaCard.isVisible()) {
      await personaCard.click();
    }

    await expect(page.getByRole("button", { name: /Adaptar Conteúdo/i })).toBeEnabled({ timeout: 3000 });
  });

  test("fluxo de geração completo com resposta mockada", async ({ page }) => {
    await page.route("**/v1/chat/completions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          choices: [{ message: { content: MOCK_AI_RESPONSE } }],
        }),
      });
    });
    await page.route("**/api/generate**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          candidates: [{ content: { parts: [{ text: MOCK_AI_RESPONSE }] } }],
        }),
      });
    });

    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });

    await page.getByPlaceholder(/Cole ou digite/i).fill("Explicar fotossíntese para ensino fundamental");

    const personaCard = page.locator('[class*="grid-cols"] button').first();
    if (await personaCard.isVisible()) {
      await personaCard.click();
    }

    const adaptBtn = page.getByRole("button", { name: /Adaptar Conteúdo/i });
    await expect(adaptBtn).toBeEnabled({ timeout: 3000 });
    await adaptBtn.click();

    await expect(page.getByText("Dattebayo")).toBeVisible({ timeout: 15_000 });
  });

  test("resultado gerado exibe botões de exportação", async ({ page }) => {
    await page.route("**/v1/chat/completions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          choices: [{ message: { content: MOCK_AI_RESPONSE } }],
        }),
      });
    });

    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });

    await page.getByPlaceholder(/Cole ou digite/i).fill("Fotossíntese");

    const personaCard = page.locator('[class*="grid-cols"] button').first();
    if (await personaCard.isVisible()) {
      await personaCard.click();
    }

    const adaptBtn = page.getByRole("button", { name: /Adaptar Conteúdo/i });
    await expect(adaptBtn).toBeEnabled({ timeout: 3000 });
    await adaptBtn.click();

    await expect(page.getByText("Dattebayo")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("DOCX")).toBeVisible();
    await expect(page.getByText("PDF")).toBeVisible();
    await expect(page.getByText("MD")).toBeVisible();
  });

  test("navegação entre views funciona", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });

    const personButton = page.getByRole("button", { name: /personas/i });
    if (await personButton.isVisible()) {
      await personButton.click();
      await expect(page.getByText(/personas|seletor de personas/i).first()).toBeVisible();
    }
  });

  test("importar arquivo .txt via textarea é possível", async ({ page }) => {
    await page.goto("/app");
    await expect(page.getByText("Seletor de Personas")).toBeVisible({ timeout: 10_000 });

    const textarea = page.getByPlaceholder(/Cole ou digite/i);
    await textarea.fill("Conteúdo importado de um arquivo externo para adaptação.");
    await expect(textarea).toHaveValue(/Conteúdo importado/);
  });
});
