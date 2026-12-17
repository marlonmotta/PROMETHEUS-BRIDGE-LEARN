/**
 * @module models
 * @description Descoberta, normalização, filtragem e cache de modelos de IA.
 *
 * Centraliza a lógica compartilhada entre Desktop (Tauri/Rust) e Web (BYOK)
 * para transformar listas brutas vindas das APIs das distribuidoras em opções
 * limpas, ordenadas e ricas em metadados para o `ModelPicker`.
 */

import { AVAILABLE_MODELS } from "./constants";

export interface ModelPricing {
  /** Custo por 1 milhão de tokens de entrada (USD) */
  inputPer1M?: number;
  /** Custo por 1 milhão de tokens de saída (USD) */
  outputPer1M?: number;
}

export interface ProviderModel {
  /** ID oficial do modelo enviado nas chamadas de API (ex: "gpt-5.4", "claude-sonnet-4-6") */
  id: string;
  /** Nome legível exibido na interface */
  name: string;
  /** Slug do provedor ("openai", "anthropic", "gemini", "groq", "openrouter", "ollama") */
  provider: string;
  /** Janela de contexto em tokens (quando informada pela API) */
  contextWindow?: number;
  /** Indica suporte a entrada de imagem (útil para OCR de fotos/provas) */
  supportsVision?: boolean;
  /** Preço estimado por 1M tokens (USD), quando informado pela distribuidora */
  pricing?: ModelPricing;
  /** Modelo gratuito (ex: endpoints `:free` do OpenRouter) */
  isFree?: boolean;
  /** Versão datada/snapshot (ex: `gpt-4o-2024-08-06`), oculta por padrão para reduzir ruído */
  isSnapshot?: boolean;
  /** Modelo principal/recomendado exibido no topo */
  recommended?: boolean;
  /** Tamanho em bytes (modelos locais do Ollama) */
  sizeBytes?: number;
  /** Timestamp UNIX em segundos da criação/publicação do modelo */
  createdAt?: number;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  model: string;
}

export type ModelListSource = "api" | "cache" | "fallback";

export const MODEL_CACHE_TTL_MS = 20 * 60 * 1000; // 20 minutos
export const MIN_API_KEY_LENGTH_FOR_DISCOVERY = 15;

/** Provedores cuja listagem de modelos exige API key */
export function providerRequiresApiKeyForModels(provider: string): boolean {
  return provider !== "openrouter" && provider !== "ollama";
}

/**
 * Tenta inferir a distribuidora apenas quando o prefixo da API key é inequívoco.
 * Usado para sugerir a troca de provedor caso o usuário cole a chave no lugar errado.
 */
export function detectProviderFromApiKey(apiKey: string): string | null {
  const trimmed = apiKey.trim();
  if (trimmed.length < MIN_API_KEY_LENGTH_FOR_DISCOVERY) return null;

  if (trimmed.startsWith("sk-or-v1-")) return "openrouter";
  if (trimmed.startsWith("sk-ant-")) return "anthropic";
  if (trimmed.startsWith("gsk_")) return "groq";
  if (trimmed.startsWith("AIza")) return "gemini";
  if (trimmed.startsWith("sk-proj-") || trimmed.startsWith("sk-svcacct-")) return "openai";

  return null;
}

/**
 * Detecta se um erro retornado pela API de listagem indica problema de autenticação (401/403).
 */
export function isAuthErrorMessage(error: unknown): boolean {
  const msg = String(error ?? "").toLowerCase();
  return (
    msg.includes("auth_error") ||
    msg.includes("401") ||
    msg.includes("403") ||
    msg.includes("unauthorized") ||
    msg.includes("invalid_api_key") ||
    msg.includes("api_key_invalid") ||
    msg.includes("authentication_error") ||
    msg.includes("invalid x-api-key")
  );
}

/**
 * Identifica snapshots/versões datadas (ex.: `-2025-04-14`, `-20250514`, `-001`, `-exp-0827`).
 * Mantém aliases principais visíveis por padrão e permite ao usuário exibir snapshots se quiser.
 */
export function isSnapshotModelId(id: string): boolean {
  return (
    /-\d{4}-\d{2}-\d{2}(?:$|-)/.test(id) ||
    /-\d{8}(?:$|-)/.test(id) ||
    /-\d{3}$/.test(id) ||
    /-exp-\d{4}$/.test(id)
  );
}

/** Padrões de modelos que não servem para geração de texto/chat pedagógico */
const NON_CHAT_PATTERNS: RegExp[] = [
  /whisper/i,
  /\btts\b/i,
  /-tts\b/i,
  /dall-e/i,
  /gpt-image/i,
  /chatgpt-image/i,
  /embedding/i,
  /moderation/i,
  /realtime/i,
  /transcribe/i,
  /\baudio\b/i,
  /\bsora\b/i,
  /\bbabbage\b/i,
  /\bdavinci\b/i,
  /\bcurie\b/i,
  /\bada\b/i,
  /text-search/i,
  /text-similarity/i,
  /code-search/i,
  /playai/i,
  /prompt-guard/i,
  /llama-guard/i,
  /\bimagen\b/i,
  /\bveo\b/i,
  /\blyria\b/i,
  /^aqa$/i,
  /distil-whisper/i,
  /canopylabs\/orpheus/i,
];

/** Verifica se o modelo deve ser ocultado por não ser voltado a texto/chat */
export function isNonChatModel(provider: string, id: string): boolean {
  if (provider === "ollama") return false;
  return NON_CHAT_PATTERNS.some((re) => re.test(id));
}

/**
 * Infere suporte a visão (OCR de imagens) quando a API não informa explicitamente.
 */
export function inferSupportsVision(
  provider: string,
  id: string,
  explicit?: boolean,
): boolean | undefined {
  if (typeof explicit === "boolean") return explicit;
  const lower = id.toLowerCase();

  if (provider === "anthropic") {
    return /claude-(3|4|opus|sonnet|haiku)/.test(lower);
  }
  if (provider === "gemini") {
    return /gemini-/.test(lower);
  }
  if (provider === "openai") {
    return /^(gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|chatgpt-4o|o1|o3|o4)/.test(lower);
  }
  if (provider === "groq") {
    return /vision|llama-4|maverick|scout/.test(lower);
  }
  if (provider === "ollama") {
    return /llava|vision|minicpm-v|moondream|bakllava|qwen.*vl|gemma3/.test(lower);
  }
  return undefined;
}

/** IDs curados que ganham destaque na seção "Recomendados" quando retornados pela API */
const CURATED_RECOMMENDED: Record<string, string[]> = {
  openai: ["gpt-5.4", "gpt-5.4-mini", "gpt-5.4-nano", "gpt-5", "gpt-5-mini", "gpt-4.1", "gpt-4o"],
  anthropic: ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5", "claude-sonnet-4-5"],
  gemini: [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.5-pro",
    "gemini-3.1-pro",
    "gemini-3.1-pro-preview",
  ],
  groq: [
    "llama-3.3-70b-versatile",
    "llama-3.1-8b-instant",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
  ],
  openrouter: [
    "anthropic/claude-sonnet-4.6",
    "openai/gpt-5.4",
    "google/gemini-3.1-pro",
    "google/gemini-2.5-flash",
    "deepseek/deepseek-v3.2",
    "qwen/qwen-3.6-plus",
  ],
};

function getRecommendedRank(provider: string, id: string): number {
  const list = CURATED_RECOMMENDED[provider];
  if (!list) return -1;
  const exact = list.indexOf(id);
  if (exact >= 0) return exact;
  return -1;
}

/**
 * Converte a lista estática de fallback (`AVAILABLE_MODELS`) em `ProviderModel[]`.
 */
export function getFallbackModels(provider: string): ProviderModel[] {
  const list = AVAILABLE_MODELS[provider];
  if (!list) return [];
  return list
    .filter((m) => m.id !== "custom_other")
    .map((m, idx) => ({
      id: m.id,
      name: m.name,
      provider,
      recommended: idx < 3,
      supportsVision: inferSupportsVision(provider, m.id),
      isSnapshot: false,
    }));
}

/**
 * Filtra, deduplica, enriquece e ordena modelos vindos da API de uma distribuidora.
 */
export function normalizeAndFilterModels(
  provider: string,
  rawModels: ProviderModel[],
): ProviderModel[] {
  const seen = new Set<string>();
  const cleaned: ProviderModel[] = [];

  for (const raw of rawModels) {
    const id = raw.id?.trim();
    if (!id || seen.has(id)) continue;
    if (isNonChatModel(provider, id)) continue;

    seen.add(id);

    const isFree =
      raw.isFree ??
      (id.endsWith(":free") ||
        (raw.pricing?.inputPer1M === 0 && raw.pricing?.outputPer1M === 0));

    const isSnapshot = raw.isSnapshot ?? (provider !== "ollama" && isSnapshotModelId(id));
    const rank = getRecommendedRank(provider, id);
    const recommended = raw.recommended ?? (rank >= 0 && !isSnapshot);

    cleaned.push({
      ...raw,
      id,
      name: raw.name?.trim() || id,
      provider,
      supportsVision: inferSupportsVision(provider, id, raw.supportsVision),
      isFree,
      isSnapshot,
      recommended,
    });
  }

  cleaned.sort((a, b) => {
    // 1. Recomendados primeiro (na ordem curada)
    if (a.recommended && !b.recommended) return -1;
    if (!a.recommended && b.recommended) return 1;
    if (a.recommended && b.recommended) {
      const ra = getRecommendedRank(provider, a.id);
      const rb = getRecommendedRank(provider, b.id);
      if (ra >= 0 && rb >= 0 && ra !== rb) return ra - rb;
    }

    // 2. Modelos principais antes de snapshots
    if (!a.isSnapshot && b.isSnapshot) return -1;
    if (a.isSnapshot && !b.isSnapshot) return 1;

    // 3. Mais recentes primeiro (quando createdAt existe)
    if (a.createdAt && b.createdAt && a.createdAt !== b.createdAt) {
      return b.createdAt - a.createdAt;
    }

    // 4. Ordem alfabética estável
    return a.name.localeCompare(b.name);
  });

  // Se nenhum modelo bateu com a lista curada (ex.: provedor lançou nova geração),
  // marca os 3 primeiros modelos não-snapshot como recomendados
  if (provider !== "ollama" && cleaned.length > 0 && !cleaned.some((m) => m.recommended)) {
    let marked = 0;
    for (const m of cleaned) {
      if (!m.isSnapshot) {
        m.recommended = true;
        marked++;
        if (marked >= 3) break;
      }
    }
  }

  return cleaned;
}

// ─── Cache em memória + sessionStorage (nunca armazena API key crua) ────────

interface CacheEntry {
  models: ProviderModel[];
  fetchedAt: number;
}

const memoryCache = new Map<string, CacheEntry>();

/** Hash curto não-reversível (djb2) para diferenciar chaves no cache sem expô-las */
function hashDiscriminator(input: string): string {
  if (!input) return "public";
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash.toString(36);
}

function buildCacheKey(provider: string, discriminator: string): string {
  return `pbl_models_v1:${provider}:${hashDiscriminator(discriminator)}`;
}

export function getCachedModels(
  provider: string,
  discriminator: string,
): CacheEntry | null {
  const key = buildCacheKey(provider, discriminator);
  const now = Date.now();

  const mem = memoryCache.get(key);
  if (mem && now - mem.fetchedAt < MODEL_CACHE_TTL_MS) {
    return mem;
  }

  if (typeof sessionStorage !== "undefined") {
    try {
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw) as CacheEntry;
        if (
          parsed &&
          Array.isArray(parsed.models) &&
          typeof parsed.fetchedAt === "number" &&
          now - parsed.fetchedAt < MODEL_CACHE_TTL_MS
        ) {
          memoryCache.set(key, parsed);
          return parsed;
        }
      }
    } catch {
      // ignora erro de leitura/JSON
    }
  }

  return null;
}

export function setCachedModels(
  provider: string,
  discriminator: string,
  models: ProviderModel[],
): number {
  const key = buildCacheKey(provider, discriminator);
  const entry: CacheEntry = { models, fetchedAt: Date.now() };
  memoryCache.set(key, entry);

  if (typeof sessionStorage !== "undefined") {
    try {
      sessionStorage.setItem(key, JSON.stringify(entry));
    } catch {
      // ignora QuotaExceededError
    }
  }

  return entry.fetchedAt;
}

export function clearCachedModels(provider?: string): void {
  if (!provider) {
    memoryCache.clear();
  } else {
    const prefix = `pbl_models_v1:${provider}:`;
    for (const key of memoryCache.keys()) {
      if (key.startsWith(prefix)) memoryCache.delete(key);
    }
  }

  if (typeof sessionStorage !== "undefined") {
    try {
      const prefix = provider ? `pbl_models_v1:${provider}:` : "pbl_models_v1:";
      const toRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(prefix)) toRemove.push(k);
      }
      for (const k of toRemove) sessionStorage.removeItem(k);
    } catch {
      // ignora ambientes restritos
    }
  }
}

// ─── Formatadores para exibição na UI ───────────────────────────────────────

export function formatContextWindow(tokens?: number): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    return `${Math.round(tokens / 1_000)}k`;
  }
  return String(tokens);
}

export function formatModelSize(bytes?: number): string | null {
  if (!bytes || bytes <= 0) return null;
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

export function formatPricing(pricing?: ModelPricing, isFree?: boolean): string | null {
  if (isFree) return "Grátis";
  if (!pricing || (pricing.inputPer1M === undefined && pricing.outputPer1M === undefined)) {
    return null;
  }
  const fmt = (n: number) => {
    if (n === 0) return "$0";
    if (n < 0.01) return `$${n.toFixed(4)}`;
    if (n < 1) return `$${n.toFixed(2)}`;
    return `$${n.toFixed(2).replace(/\.00$/, "")}`;
  };
  if (pricing.inputPer1M !== undefined && pricing.outputPer1M !== undefined) {
    return `${fmt(pricing.inputPer1M)} / ${fmt(pricing.outputPer1M)}`;
  }
  const single = pricing.inputPer1M ?? pricing.outputPer1M;
  return single !== undefined ? fmt(single) : null;
}
