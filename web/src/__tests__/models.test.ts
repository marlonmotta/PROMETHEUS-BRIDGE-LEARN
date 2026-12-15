/**
 * @file models.test.ts
 * @description Testes unitários do módulo @pbl/shared/models
 * (normalização, filtragem, detecção de provedor por chave, cache e formatadores).
 */

import { describe, it, expect, beforeEach } from "vitest";
import {
  clearCachedModels,
  detectProviderFromApiKey,
  formatContextWindow,
  formatModelSize,
  formatPricing,
  getCachedModels,
  getFallbackModels,
  isAuthErrorMessage,
  isNonChatModel,
  isSnapshotModelId,
  normalizeAndFilterModels,
  providerRequiresApiKeyForModels,
  setCachedModels,
  type ProviderModel,
} from "@pbl/shared/models";

beforeEach(() => {
  sessionStorage.clear();
  clearCachedModels();
});

describe("detectProviderFromApiKey", () => {
  it("identifica prefixos inequívocos das distribuidoras", () => {
    expect(detectProviderFromApiKey("sk-ant-api03-1234567890abcdef")).toBe("anthropic");
    expect(detectProviderFromApiKey("sk-or-v1-1234567890abcdef")).toBe("openrouter");
    expect(detectProviderFromApiKey("gsk_1234567890abcdefghij")).toBe("groq");
    expect(detectProviderFromApiKey("AIzaSyAbCdEfGhIjKlMnOpQrStUv")).toBe("gemini");
    expect(detectProviderFromApiKey("sk-proj-1234567890abcdefghij")).toBe("openai");
  });

  it("retorna null para chaves curtas ou prefixos ambíguos", () => {
    expect(detectProviderFromApiKey("sk-ant-123")).toBeNull();
    expect(detectProviderFromApiKey("sk-legacy-key-1234567890")).toBeNull();
    expect(detectProviderFromApiKey("")).toBeNull();
  });
});

describe("providerRequiresApiKeyForModels", () => {
  it("dispensa API key apenas para openrouter e ollama", () => {
    expect(providerRequiresApiKeyForModels("openrouter")).toBe(false);
    expect(providerRequiresApiKeyForModels("ollama")).toBe(false);
    expect(providerRequiresApiKeyForModels("openai")).toBe(true);
    expect(providerRequiresApiKeyForModels("anthropic")).toBe(true);
    expect(providerRequiresApiKeyForModels("gemini")).toBe(true);
    expect(providerRequiresApiKeyForModels("groq")).toBe(true);
  });
});

describe("isAuthErrorMessage", () => {
  it("reconhece erros 401/403 e AUTH_ERROR", () => {
    expect(isAuthErrorMessage("AUTH_ERROR: HTTP 401 do OpenAI")).toBe(true);
    expect(isAuthErrorMessage(new Error("HTTP 403 Forbidden"))).toBe(true);
    expect(isAuthErrorMessage("invalid_api_key")).toBe(true);
    expect(isAuthErrorMessage("Timeout: o provedor não respondeu")).toBe(false);
  });
});

describe("isSnapshotModelId e isNonChatModel", () => {
  it("detecta snapshots datados corretamente", () => {
    expect(isSnapshotModelId("gpt-4o-2024-08-06")).toBe(true);
    expect(isSnapshotModelId("claude-3-5-sonnet-20241022")).toBe(true);
    expect(isSnapshotModelId("gemini-2.5-flash-001")).toBe(true);
    expect(isSnapshotModelId("gpt-5.4")).toBe(false);
    expect(isSnapshotModelId("claude-sonnet-4-6")).toBe(false);
  });

  it("filtra modelos que não são de chat/texto em provedores cloud", () => {
    expect(isNonChatModel("openai", "whisper-1")).toBe(true);
    expect(isNonChatModel("openai", "tts-1-hd")).toBe(true);
    expect(isNonChatModel("openai", "text-embedding-3-large")).toBe(true);
    expect(isNonChatModel("openai", "dall-e-3")).toBe(true);
    expect(isNonChatModel("openai", "omni-moderation-latest")).toBe(true);
    expect(isNonChatModel("groq", "llama-guard-3-8b")).toBe(true);
    expect(isNonChatModel("openai", "gpt-5.4")).toBe(false);
    // Ollama preserva tudo que o usuário instalou
    expect(isNonChatModel("ollama", "whisper-custom")).toBe(false);
  });
});

describe("normalizeAndFilterModels", () => {
  it("filtra não-chat, deduplica, ordena recomendados e identifica snapshots", () => {
    const raw: ProviderModel[] = [
      { id: "whisper-1", name: "whisper-1", provider: "openai" },
      { id: "text-embedding-3-small", name: "text-embedding-3-small", provider: "openai" },
      { id: "gpt-4o-2024-08-06", name: "gpt-4o-2024-08-06", provider: "openai", createdAt: 1720000000 },
      { id: "gpt-5.4-mini", name: "gpt-5.4-mini", provider: "openai", createdAt: 1750000000 },
      { id: "gpt-5.4", name: "gpt-5.4", provider: "openai", createdAt: 1751000000 },
      { id: "gpt-5.4", name: "gpt-5.4 dup", provider: "openai" },
    ];

    const result = normalizeAndFilterModels("openai", raw);
    expect(result.map((m) => m.id)).toEqual([
      "gpt-5.4",
      "gpt-5.4-mini",
      "gpt-4o-2024-08-06",
    ]);
    expect(result[0].recommended).toBe(true);
    expect(result[0].supportsVision).toBe(true);
    expect(result[2].isSnapshot).toBe(true);
    expect(result[2].recommended).toBe(false);
  });

  it("marca top 3 não-snapshots como recomendados quando nenhum bate com lista curada", () => {
    const raw: ProviderModel[] = [
      { id: "future-v1", name: "Future v1", provider: "openai", createdAt: 1800000000 },
      { id: "future-v2", name: "Future v2", provider: "openai", createdAt: 1805000000 },
      { id: "future-v3", name: "Future v3", provider: "openai", createdAt: 1810000000 },
      { id: "future-v4", name: "Future v4", provider: "openai", createdAt: 1790000000 },
    ];

    const result = normalizeAndFilterModels("openai", raw);
    expect(result.filter((m) => m.recommended).map((m) => m.id)).toEqual([
      "future-v3",
      "future-v2",
      "future-v1",
    ]);
  });

  it("respeita supportsVision=false explícito vindo da API", () => {
    const result = normalizeAndFilterModels("openrouter", [
      {
        id: "openai/gpt-text-only",
        name: "Text Only",
        provider: "openrouter",
        supportsVision: false,
      },
    ]);
    expect(result[0].supportsVision).toBe(false);
  });
});

describe("cache de modelos", () => {
  it("armazena e recupera modelos sem nunca gravar a API key crua no sessionStorage", () => {
    const secretKey = "sk-proj-SUPER_SECRET_KEY_987654321";
    const models = getFallbackModels("openai");

    setCachedModels("openai", secretKey, models);

    const hit = getCachedModels("openai", secretKey);
    expect(hit).not.toBeNull();
    expect(hit!.models).toEqual(models);

    // Chave diferente não compartilha cache
    expect(getCachedModels("openai", "sk-proj-OUTRA_CHAVE_123456")).toBeNull();

    // Garante que o segredo não vazou em nenhuma chave ou valor do sessionStorage
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i) || "";
      const v = sessionStorage.getItem(k) || "";
      expect(k).not.toContain(secretKey);
      expect(v).not.toContain(secretKey);
    }

    clearCachedModels("openai");
    expect(getCachedModels("openai", secretKey)).toBeNull();
  });
});

describe("formatadores", () => {
  it("formata janela de contexto, tamanho de modelo local e preço", () => {
    expect(formatContextWindow(1_048_576)).toBe("1.0M");
    expect(formatContextWindow(2_000_000)).toBe("2M");
    expect(formatContextWindow(128_000)).toBe("128k");
    expect(formatContextWindow(0)).toBeNull();

    expect(formatModelSize(2_147_483_648)).toBe("2.0 GB");
    expect(formatModelSize(524_288_000)).toBe("500 MB");

    expect(formatPricing(undefined, true)).toBe("Grátis");
    expect(formatPricing({ inputPer1M: 3, outputPer1M: 15 }, false)).toBe("$3 / $15");
    expect(formatPricing({ inputPer1M: 0.25, outputPer1M: 1.25 }, false)).toBe("$0.25 / $1.25");
  });
});
