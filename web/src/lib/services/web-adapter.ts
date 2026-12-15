/**
 * @module WebAdapter
 * @description Implementação web do IAppService.
 *
 * Substitui as chamadas Tauri (invoke) por APIs nativas do browser:
 * - Personas: fetch do GitHub raw content
 * - IA: fetch direto para os provedores (modo BYOK)
 * - Storage: localStorage
 * - Export: Blob + download link
 */

import { MODEL_PLACEHOLDERS, type Persona } from "@pbl/shared/constants";
import type { ConnectionTestResult, ProviderModel } from "@pbl/shared/models";
import type { IAppService, AIRequest, TestConnectionRequest } from "./types";
import { downloadBlob } from "./download-blob";
import { textToHtml } from "@pbl/shared/export";
import { t as tStandalone, getLocale } from "@pbl/shared/i18n";

const GITHUB_RAW_DIRECT =
  "https://raw.githubusercontent.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN/main/personas";

/** Em dev, usa proxy do Vite para evitar bloqueio do Brave Shields */
const GITHUB_RAW = import.meta.env.DEV ? "/api/personas" : GITHUB_RAW_DIRECT;

const MANIFEST_URL = `${GITHUB_RAW}/manifest.json`;

/** Endpoints das APIs de IA por provedor */
const AI_ENDPOINTS: Record<string, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  anthropic: "https://api.anthropic.com/v1/messages",
  gemini: "https://generativelanguage.googleapis.com/v1beta/models/",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
};

/** Endpoints oficiais de listagem de modelos por provedor */
const MODEL_LIST_ENDPOINTS: Record<string, string> = {
  openai: "https://api.openai.com/v1/models",
  anthropic: "https://api.anthropic.com/v1/models?limit=100",
  gemini: "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",
  openrouter: "https://openrouter.ai/api/v1/models",
  groq: "https://api.groq.com/openai/v1/models",
};

/** MIME types por formato de exportação */
const MIME_TYPES: Record<string, string> = {
  txt: "text/plain",
  md: "text/markdown",
  html: "text/html",
};

export class WebAdapter implements IAppService {
  // ── Personas ──────────────────────────────────────────────────────────

  /** TTL do cache de personas: 24 horas */
  private static readonly CACHE_TTL_MS = 24 * 60 * 60 * 1000;

  /** Verifica se o cache de personas está dentro do TTL */
  private isCacheValid(): boolean {
    const ts = Number(localStorage.getItem("pbl_personas_cache_ts") || "0");
    return ts > 0 && Date.now() - ts < WebAdapter.CACHE_TTL_MS;
  }

  async loadPersonas(): Promise<Persona[]> {
    try {
      // Se cache é válido (< 24h), usa direto sem fetch
      if (this.isCacheValid()) {
        const cached = localStorage.getItem("pbl_personas_cache");
        if (cached) return JSON.parse(cached);
      }

      const resp = await fetch(MANIFEST_URL);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const manifest = await resp.json();

      // Parallel fetch: todas as personas ao mesmo tempo (vs serial N+1)
      const entries = manifest.personas || [];
      const results = await Promise.allSettled(
        entries.map(
          async (entry: string | { category: string; file: string }) => {
            const path =
              typeof entry === "string"
                ? entry
                : `${entry.category}/${entry.file}`;
            const r = await fetch(`${GITHUB_RAW}/${path}`);
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            const p = await r.json();
            return { ...p, _source: "remote" } as Persona;
          },
        ),
      );
      const personas = results
        .filter(
          (r): r is PromiseFulfilledResult<Persona> => r.status === "fulfilled",
        )
        .map((r) => r.value);

      // Personas importadas via 'Adicionar persona' (source: 'local') vivem no cache
      // ao lado das remotas, mas NÃO são sobrescritas por atualizações do catálogo GitHub.
      // Estratégia additive: locais SÃO ADICIONADAS às remotas, nunca substituídas.
      // Isso garante que uma atualização do catálogo não apague silenciosamente
      // personas customizadas que o professor importou - que seria um bug crítico de UX.
      // O Set de IDs remotos é O(1) lookup vs O(n²) de comparação aninhada.
      try {
        const cached = localStorage.getItem("pbl_personas_cache");
        if (cached) {
          const local: Persona[] = JSON.parse(cached);
          const remoteIds = new Set(personas.map((p) => p.meta?.id));
          for (const lp of local) {
            if (!remoteIds.has(lp.meta?.id)) {
              personas.push(lp);
            }
          }
        }
      } catch (e) {
        console.warn(tStandalone("dev.cacheCorrupted", getLocale()), e);
      }

      // Atualiza cache com timestamp (protegido contra QuotaExceededError)
      try {
        localStorage.setItem("pbl_personas_cache", JSON.stringify(personas));
        localStorage.setItem("pbl_personas_cache_ts", String(Date.now()));
      } catch (e) {
        console.warn(tStandalone("dev.saveCacheFailed", getLocale()), e);
      }
      return personas;
    } catch (e) {
      console.warn(tStandalone("dev.remoteLoadFailed", getLocale()), e);
      // Offline: tenta cache (mesmo expirado, como fallback)
      try {
        const cached = localStorage.getItem("pbl_personas_cache");
        return cached ? JSON.parse(cached) : [];
      } catch (e) {
        console.warn(tStandalone("dev.offlineCacheReadFailed", getLocale()), e);
        return [];
      }
    }
  }

  async updatePersonasOnline(): Promise<Persona[]> {
    // Invalida cache para forçar re-fetch do GitHub (não usar cache stale)
    this.invalidatePersonasCache();
    return this.loadPersonas();
  }

  /**
   * Invalida o cache de personas, forçando um novo fetch do GitHub
   * na próxima chamada a loadPersonas().
   *
   * Usado pelo botão "Atualizar catálogo" na UI - resolve o problema
   * de o professor não conseguir baixar personas novas sem limpar
   * o localStorage manualmente (cache TTL fixo de 24h).
   */
  invalidatePersonasCache(): void {
    localStorage.removeItem("pbl_personas_cache_ts");
  }

  async deletePersona(id: string): Promise<void> {
    try {
      const cached = localStorage.getItem("pbl_personas_cache");
      if (cached) {
        const personas: Persona[] = JSON.parse(cached);
        const filtered = personas.filter((p) => p.meta?.id !== id);
        localStorage.setItem("pbl_personas_cache", JSON.stringify(filtered));
      }
    } catch (e) {
      console.warn(tStandalone("dev.deleteCacheFailed", getLocale()), e);
    }
  }

  async addPersonaFromJson(jsonStr: string): Promise<Persona> {
    // Limite de tamanho: 100KB por persona para prevenir DoS (paridade com Rust backend)
    if (jsonStr.length > 100_000) {
      throw new Error(tStandalone("errors.personaSizeLimit", getLocale()));
    }
    const persona: Persona = JSON.parse(jsonStr);
    if (!persona?.meta?.id || !persona?.meta?.display_name) {
      throw new Error(tStandalone("errors.personaInvalid", getLocale()));
    }
    try {
      const cached = localStorage.getItem("pbl_personas_cache");
      const personas: Persona[] = cached ? JSON.parse(cached) : [];
      const idx = personas.findIndex((p) => p.meta?.id === persona.meta.id);
      const entry: Persona = { ...persona, _source: "local" };
      if (idx >= 0) {
        personas[idx] = entry;
      } else {
        personas.push(entry);
      }
      localStorage.setItem("pbl_personas_cache", JSON.stringify(personas));
    } catch (e) {
      console.warn(tStandalone("dev.saveCacheFailed", getLocale()), e);
    }
    return persona;
  }

  // ── AI ─────────────────────────────────────────────────────────────────

  /** Chave no localStorage para rate limit cross-tab de IA */
  private static readonly RATE_LIMIT_KEY = "pbl_last_invoke_ts";
  /** Intervalo mínimo entre chamadas de IA (ms) */
  private static readonly MIN_INVOKE_INTERVAL = 3000;
  /** Timeout global para chamadas de IA (60 segundos) */
  private static readonly AI_TIMEOUT_MS = 60_000;

  async invokeAI(params: AIRequest): Promise<string> {
    // Rate limiting cross-tab: lê/escreve em localStorage para que
    // múltiplas abas abertas compartilhem a mesma janela de rate limit.
    // Isso espelha o comportamento do AtomicU64 no backend Rust.
    const now = Date.now();
    const lastStr = localStorage.getItem(WebAdapter.RATE_LIMIT_KEY);
    const last = lastStr ? Number(lastStr) : 0;
    const elapsed = now - last;
    if (elapsed < WebAdapter.MIN_INVOKE_INTERVAL) {
      throw new Error(
        tStandalone("errors.rateLimitSeconds", getLocale(), {
          seconds: Math.ceil((WebAdapter.MIN_INVOKE_INTERVAL - elapsed) / 1000),
        }),
      );
    }
    localStorage.setItem(WebAdapter.RATE_LIMIT_KEY, String(now));

    const { provider, apiKey, model, systemPrompt, userContent } = params;

    if (provider === "ollama") {
      throw new Error(tStandalone("errors.ollamaNotSupported", getLocale()));
    }

    if (!AI_ENDPOINTS[provider]) {
      throw new Error(`Provedor desconhecido: ${provider}`);
    }

    if (!apiKey.trim()) {
      throw new Error(`API key ausente para ${provider}`);
    }

    // Gemini tem API diferente
    if (provider === "gemini") {
      return this.callGemini(apiKey, model, systemPrompt, userContent);
    }

    // Anthropic tem API diferente
    if (provider === "anthropic") {
      return this.callAnthropic(apiKey, model, systemPrompt, userContent);
    }

    // OpenAI-compatible (OpenAI, OpenRouter, Groq)
    const endpoint = AI_ENDPOINTS[provider];
    if (!endpoint) throw new Error(`Provedor desconhecido: ${provider}`);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    };

    // OpenRouter requer header extra
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = window.location.origin;
    }

    const resp = await fetch(endpoint, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(WebAdapter.AI_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent },
        ],
      }),
    }).catch((err) => {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(tStandalone("errors.timeoutProvider", getLocale(), { provider }));
      }
      if (err instanceof TypeError) {
        throw new Error(tStandalone("errors.corsError", getLocale()));
      }
      throw err;
    });

    if (!resp.ok) {
      const err = await resp.text();
      throw new Error(this.formatProviderHttpError(resp.status, provider, err));
    }

    const data = await resp.json();
    return data.choices?.[0]?.message?.content || "";
  }

  private formatProviderHttpError(
    status: number,
    provider: string,
    body: string,
  ): string {
    const lower = body.toLowerCase();
    if (status === 401 || status === 403) {
      return `Erro ${status} (${provider}): API key inválida ou sem permissão.`;
    }
    if (status === 404) {
      return `Erro 404 (${provider}): modelo não encontrado ou indisponível para sua conta.`;
    }
    if (status === 429) {
      if (
        lower.includes("limit: 0") ||
        lower.includes("limit:0") ||
        lower.includes("free_tier")
      ) {
        return `Erro 429 (${provider}): este modelo não tem cota gratuita ativa na sua conta. Tente um modelo mais leve (ex.: gemini-2.5-flash) ou ative o faturamento.`;
      }
      return `Erro 429 (${provider}): limite de requisições ou cota excedido. Aguarde cerca de 1 minuto ou escolha um modelo mais leve (ex.: flash/mini).`;
    }
    if (status >= 500 && status <= 504) {
      return `Erro ${status} (${provider}): serviço temporariamente indisponível. Tente novamente em instantes.`;
    }
    return `Erro ${status} (${provider}): ${body}`;
  }

  private async callAnthropic(
    apiKey: string,
    model: string,
    systemPrompt: string,
    userContent: string,
  ): Promise<string> {
    const resp = await fetch(AI_ENDPOINTS.anthropic, {
      method: "POST",
      signal: AbortSignal.timeout(WebAdapter.AI_TIMEOUT_MS),
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: systemPrompt,
        messages: [{ role: "user", content: userContent }],
      }),
    }).catch((err) => {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(tStandalone("errors.timeoutProvider", getLocale(), { provider: "anthropic" }));
      }
      if (err instanceof TypeError) {
        throw new Error(tStandalone("errors.corsError", getLocale()));
      }
      throw err;
    });
    if (!resp.ok) {
      throw new Error(
        this.formatProviderHttpError(resp.status, "Anthropic", await resp.text()),
      );
    }
    const data = await resp.json();
    return data.content?.[0]?.text || "";
  }

  private async callGemini(
    apiKey: string,
    model: string,
    systemPrompt: string,
    userContent: string,
  ): Promise<string> {
    const url = `${AI_ENDPOINTS.gemini}${encodeURIComponent(model)}:generateContent`;
    const resp = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(WebAdapter.AI_TIMEOUT_MS),
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ parts: [{ text: userContent }] }],
      }),
    }).catch((err) => {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(tStandalone("errors.timeoutProvider", getLocale(), { provider: "gemini" }));
      }
      if (err instanceof TypeError) {
        throw new Error(tStandalone("errors.corsError", getLocale()));
      }
      throw err;
    });
    if (!resp.ok) {
      throw new Error(
        this.formatProviderHttpError(resp.status, "Gemini", await resp.text()),
      );
    }
    const data = await resp.json();
    const parts: Array<{ text?: string; thought?: boolean }> =
      data.candidates?.[0]?.content?.parts || [];
    const visibleText = parts
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("");
    return visibleText || parts[0]?.text || "";
  }

  async checkOllama(): Promise<boolean> {
    // Na web, Ollama não é suportado
    return false;
  }

  /** Timeout para listagem e teste de conexão (15 segundos) */
  private static readonly MODEL_LIST_TIMEOUT_MS = 10_000;
  private static readonly TEST_CONNECTION_TIMEOUT_MS = 15_000;

  async testConnection(
    params: TestConnectionRequest,
  ): Promise<ConnectionTestResult> {
    const { mode, provider, apiKey, model } = params;
    if (mode === "offline" || provider === "ollama") {
      throw new Error(tStandalone("errors.ollamaNotSupported", getLocale()));
    }

    const trimmedKey = apiKey.trim();
    if (!trimmedKey) {
      throw new Error("Informe uma API key antes de testar a conexão.");
    }

    const effectiveModel =
      model.trim() || MODEL_PLACEHOLDERS[provider] || "gpt-5.4";
    const pingPrompt = "Reply with only: OK";
    const start = Date.now();

    if (provider === "gemini") {
      const url = `${AI_ENDPOINTS.gemini}${encodeURIComponent(effectiveModel)}:generateContent`;
      const resp = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(WebAdapter.TEST_CONNECTION_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": trimmedKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: pingPrompt }] }],
          generationConfig: { maxOutputTokens: 256 },
        }),
      }).catch((err) => {
        if (err instanceof DOMException && err.name === "TimeoutError") {
          throw new Error(
            tStandalone("errors.timeoutProvider", getLocale(), {
              provider: "gemini",
            }),
          );
        }
        if (err instanceof TypeError) {
          throw new Error(tStandalone("errors.corsError", getLocale()));
        }
        throw err;
      });
      if (!resp.ok) {
        throw new Error(
          this.formatProviderHttpError(resp.status, "Gemini", await resp.text()),
        );
      }
      return { ok: true, latencyMs: Date.now() - start, model: effectiveModel };
    }

    if (provider === "anthropic") {
      const resp = await fetch(AI_ENDPOINTS.anthropic, {
        method: "POST",
        signal: AbortSignal.timeout(WebAdapter.TEST_CONNECTION_TIMEOUT_MS),
        headers: {
          "Content-Type": "application/json",
          "x-api-key": trimmedKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: effectiveModel,
          max_tokens: 16,
          messages: [{ role: "user", content: pingPrompt }],
        }),
      }).catch((err) => {
        if (err instanceof DOMException && err.name === "TimeoutError") {
          throw new Error(
            tStandalone("errors.timeoutProvider", getLocale(), {
              provider: "anthropic",
            }),
          );
        }
        if (err instanceof TypeError) {
          throw new Error(tStandalone("errors.corsError", getLocale()));
        }
        throw err;
      });
      if (!resp.ok) {
        throw new Error(
          this.formatProviderHttpError(
            resp.status,
            "Anthropic",
            await resp.text(),
          ),
        );
      }
      return { ok: true, latencyMs: Date.now() - start, model: effectiveModel };
    }

    const endpoint = AI_ENDPOINTS[provider];
    if (!endpoint) throw new Error(`Provedor desconhecido: ${provider}`);

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${trimmedKey}`,
    };
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = window.location.origin;
    }

    const resp = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(WebAdapter.TEST_CONNECTION_TIMEOUT_MS),
      headers,
      body: JSON.stringify({
        model: effectiveModel,
        messages: [{ role: "user", content: pingPrompt }],
      }),
    }).catch((err) => {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(
          tStandalone("errors.timeoutProvider", getLocale(), { provider }),
        );
      }
      if (err instanceof TypeError) {
        throw new Error(tStandalone("errors.corsError", getLocale()));
      }
      throw err;
    });
    if (!resp.ok) {
      throw new Error(
        this.formatProviderHttpError(resp.status, provider, await resp.text()),
      );
    }
    return { ok: true, latencyMs: Date.now() - start, model: effectiveModel };
  }

  async listModels(
    provider: string,
    apiKey: string,
    _ollamaUrl?: string,
  ): Promise<ProviderModel[]> {
    if (provider === "ollama") {
      return [];
    }

    const endpoint = MODEL_LIST_ENDPOINTS[provider];
    if (!endpoint) {
      throw new Error(`Provedor desconhecido: ${provider}`);
    }

    const trimmedKey = apiKey.trim();
    if (provider !== "openrouter" && !trimmedKey) {
      throw new Error(`AUTH_ERROR: API key ausente para ${provider}`);
    }

    const headers: Record<string, string> = {};
    if (provider === "gemini") {
      headers["x-goog-api-key"] = trimmedKey;
    } else if (provider === "anthropic") {
      headers["x-api-key"] = trimmedKey;
      headers["anthropic-version"] = "2023-06-01";
      headers["anthropic-dangerous-direct-browser-access"] = "true";
    } else if (provider === "openrouter") {
      if (trimmedKey) headers["Authorization"] = `Bearer ${trimmedKey}`;
    } else {
      headers["Authorization"] = `Bearer ${trimmedKey}`;
    }

    const resp = await fetch(endpoint, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(WebAdapter.MODEL_LIST_TIMEOUT_MS),
    }).catch((err) => {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        throw new Error(
          tStandalone("errors.timeoutProvider", getLocale(), { provider }),
        );
      }
      if (err instanceof TypeError) {
        throw new Error(tStandalone("errors.corsError", getLocale()));
      }
      throw err;
    });

    if (resp.status === 401 || resp.status === 403) {
      throw new Error(`AUTH_ERROR: HTTP ${resp.status} do ${provider}`);
    }
    if (!resp.ok) {
      throw new Error(`Erro ${resp.status} do ${provider}`);
    }

    const data = await resp.json();

    if (provider === "gemini") {
      const models = Array.isArray(data?.models) ? data.models : [];
      return models
        .filter(
          (m: { supportedGenerationMethods?: unknown }) =>
            Array.isArray(m?.supportedGenerationMethods) &&
            m.supportedGenerationMethods.includes("generateContent"),
        )
        .map((m: { name?: string; displayName?: string; inputTokenLimit?: number }) => {
          const rawName = String(m.name || "");
          const id = rawName.startsWith("models/") ? rawName.slice(7) : rawName;
          return {
            id,
            name: m.displayName?.trim() || id,
            provider: "gemini",
            contextWindow:
              typeof m.inputTokenLimit === "number" ? m.inputTokenLimit : undefined,
          } satisfies ProviderModel;
        })
        .filter((m: ProviderModel) => Boolean(m.id));
    }

    if (provider === "anthropic") {
      const models = Array.isArray(data?.data) ? data.data : [];
      return models
        .map((m: { id?: string; display_name?: string; created_at?: string }) => {
          const id = String(m.id || "").trim();
          const parsedMs = m.created_at ? Date.parse(m.created_at) : NaN;
          return {
            id,
            name: m.display_name?.trim() || id,
            provider: "anthropic",
            createdAt: Number.isFinite(parsedMs) ? Math.floor(parsedMs / 1000) : undefined,
          } satisfies ProviderModel;
        })
        .filter((m: ProviderModel) => Boolean(m.id));
    }

    if (provider === "openrouter") {
      const models = Array.isArray(data?.data) ? data.data : [];
      const parsePer1M = (val: unknown): number | undefined => {
        const n = typeof val === "string" ? Number(val) : typeof val === "number" ? val : NaN;
        if (!Number.isFinite(n) || n < 0) return undefined;
        return n * 1_000_000;
      };

      return models
        .map(
          (m: {
            id?: string;
            name?: string;
            context_length?: number;
            created?: number;
            architecture?: { input_modalities?: unknown };
            pricing?: { prompt?: unknown; completion?: unknown };
          }) => {
            const id = String(m.id || "").trim();
            const inputPer1M = parsePer1M(m.pricing?.prompt);
            const outputPer1M = parsePer1M(m.pricing?.completion);
            const supportsVision = Array.isArray(m.architecture?.input_modalities)
              ? m.architecture.input_modalities.includes("image")
              : undefined;
            const isFree =
              id.endsWith(":free") || (inputPer1M === 0 && outputPer1M === 0);
            const pricing =
              inputPer1M !== undefined || outputPer1M !== undefined
                ? { inputPer1M, outputPer1M }
                : undefined;

            return {
              id,
              name: m.name?.trim() || id,
              provider: "openrouter",
              contextWindow:
                typeof m.context_length === "number" ? m.context_length : undefined,
              supportsVision,
              pricing,
              isFree,
              createdAt: typeof m.created === "number" ? m.created : undefined,
            } satisfies ProviderModel;
          },
        )
        .filter((m: ProviderModel) => Boolean(m.id));
    }

    // OpenAI & Groq (formato OpenAI-compatible)
    const models = Array.isArray(data?.data) ? data.data : [];
    return models
      .filter((m: { active?: boolean }) => m?.active !== false)
      .map((m: { id?: string; context_window?: number; created?: number }) => {
        const id = String(m.id || "").trim();
        return {
          id,
          name: id,
          provider,
          contextWindow:
            typeof m.context_window === "number" ? m.context_window : undefined,
          createdAt: typeof m.created === "number" ? m.created : undefined,
        } satisfies ProviderModel;
      })
      .filter((m: ProviderModel) => Boolean(m.id));
  }

  // ── Storage ────────────────────────────────────────────────────────────

  async getApiKey(): Promise<string> {
    try {
      return sessionStorage.getItem("pbl_api_key") || "";
    } catch {
      return "";
    }
  }

  async saveApiKey(apiKey: string): Promise<void> {
    try {
      sessionStorage.setItem("pbl_api_key", apiKey);
    } catch {
      // ignore restricted storage contexts
    }
  }

  async deleteApiKey(): Promise<void> {
    try {
      sessionStorage.removeItem("pbl_api_key");
    } catch {
      // ignore restricted storage contexts
    }
  }

  // ── Export ─────────────────────────────────────────────────────────────

  async exportFile(
    content: string,
    format: string,
    filename: string,
  ): Promise<void> {
    // DOCX e PDF usam bibliotecas especializadas (lazy-loaded)
    if (format === "docx") {
      const { exportDocx } = await import("./web-exporters");
      return exportDocx(content, filename || "pbl-adaptacao.docx");
    }
    if (format === "pdf") {
      const { exportPdf } = await import("./web-exporters");
      return exportPdf(content, filename || "pbl-adaptacao.pdf");
    }

    // HTML converte Markdown em documento HTML formatado (exceto se já for HTML completo)
    const finalContent =
      format === "html" && !/^\s*<!doctype html/i.test(content)
        ? textToHtml(content)
        : content;

    // TXT, MD, HTML - download via Blob
    const mime = MIME_TYPES[format] || "text/plain";
    const blob = new Blob([finalContent], { type: `${mime};charset=utf-8` });
    downloadBlob(blob, filename || `pbl-adaptacao.${format}`);
  }
}
