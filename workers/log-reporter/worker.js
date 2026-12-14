/**
 * PBL Log Reporter — Cloudflare Worker
 *
 * Recebe logs de erro do app PBL e cria Issues anônimas no GitHub.
 * O professor NÃO precisa ter conta no GitHub.
 *
 * Secrets necessários (configurar via Wrangler):
 *   - GITHUB_TOKEN: Personal Access Token com permissão `issues:write`
 *   - REPORT_API_KEY (opcional, recomendado): token de cliente enviado no header `X-PBL-Report-Key`
 *   - ALLOWED_ORIGIN (opcional): origem permitida para CORS (ex: https://pbl.example.com)
 */

const GITHUB_REPO = "marlonmotta/PROMETHEUS-BRIDGE-LEARN";
const MAX_BODY_BYTES = 64 * 1024;
const MAX_LOG_CHARS = 50_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 5;

/** Rate limiter em memória por IP (melhor esforço dentro do isolate) */
const ipWindowMap = new Map();

function getCorsHeaders(request, env) {
  const configured = env.ALLOWED_ORIGIN;
  const reqOrigin = request.headers.get("Origin") || "";
  const origin = configured
    ? reqOrigin === configured
      ? configured
      : configured
    : "*";
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-PBL-Report-Key",
    Vary: "Origin",
  };
}

function checkRateLimit(ip) {
  const now = Date.now();
  const entry = ipWindowMap.get(ip);
  if (!entry || now - entry.start > RATE_LIMIT_WINDOW_MS) {
    ipWindowMap.set(ip, { start: now, count: 1 });
    // Limpa mapa se crescer demais
    if (ipWindowMap.size > 1000) {
      for (const [key, val] of ipWindowMap) {
        if (now - val.start > RATE_LIMIT_WINDOW_MS) ipWindowMap.delete(key);
      }
    }
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) return false;
  entry.count += 1;
  return true;
}

/** Remove possíveis chaves de API/tokens sensíveis antes de abrir issue pública */
function redactSecrets(text) {
  return text
    .replace(/sk-[a-zA-Z0-9_-]{16,}/g, "[REDACTED_OPENAI_KEY]")
    .replace(/sk-ant-[a-zA-Z0-9_-]{16,}/g, "[REDACTED_ANTHROPIC_KEY]")
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, "[REDACTED_GEMINI_KEY]")
    .replace(/gsk_[a-zA-Z0-9_-]{16,}/g, "[REDACTED_GROQ_KEY]")
    .replace(/gh[pousr]_[a-zA-Z0-9]{20,}/g, "[REDACTED_GITHUB_TOKEN]")
    .replace(/Bearer\s+[a-zA-Z0-9._-]{16,}/gi, "Bearer [REDACTED]");
}

function sanitizeMeta(value, fallback) {
  if (typeof value !== "string") return fallback;
  const cleaned = value.replace(/[^a-zA-Z0-9._\s-]/g, "").trim().slice(0, 48);
  return cleaned || fallback;
}

export default {
  async fetch(request, env) {
    const corsHeaders = getCorsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Método não permitido" }, 405, corsHeaders);
    }

    if (env.REPORT_API_KEY) {
      const provided = request.headers.get("X-PBL-Report-Key") || "";
      if (provided !== env.REPORT_API_KEY) {
        return jsonResponse({ error: "Não autorizado" }, 401, corsHeaders);
      }
    }

    const clientIp =
      request.headers.get("CF-Connecting-IP") ||
      request.headers.get("X-Forwarded-For") ||
      "unknown";
    if (!checkRateLimit(clientIp)) {
      return jsonResponse(
        { error: "Muitas solicitações. Aguarde um minuto." },
        429,
        corsHeaders,
      );
    }

    const contentLength = Number(request.headers.get("Content-Length") || "0");
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "Payload muito grande" }, 413, corsHeaders);
    }

    try {
      const rawText = await request.text();
      if (rawText.length > MAX_BODY_BYTES) {
        return jsonResponse({ error: "Payload muito grande" }, 413, corsHeaders);
      }

      const body = JSON.parse(rawText);
      const { log, appVersion, platform } = body || {};

      if (!log || typeof log !== "string" || log.trim().length === 0) {
        return jsonResponse({ error: "Log vazio ou inválido" }, 400, corsHeaders);
      }

      const redacted = redactSecrets(log);
      const truncatedLog =
        redacted.length > MAX_LOG_CHARS
          ? redacted.slice(-MAX_LOG_CHARS) +
            "\n\n[...truncado — mostrando últimos 50K chars]"
          : redacted;
      // Impede quebra de bloco Markdown por sequências de crases
      const safeLog = truncatedLog.replace(/```/g, "'''");

      const safeVersion = sanitizeMeta(appVersion, "desconhecida");
      const safePlatform = sanitizeMeta(platform, "desconhecida");

      const now = new Date().toISOString();
      const issueTitle = `[Auto-Report] Log de erro — ${now.split("T")[0]}`;
      const issueBody = [
        "## Relatório Automático de Erro (Anônimo)",
        "",
        `**Data:** ${now}`,
        `**Versão:** ${safeVersion}`,
        `**Plataforma:** ${safePlatform}`,
        "",
        "---",
        "",
        "### Log de Erro",
        "",
        "```text",
        safeLog,
        "```",
        "",
        "---",
        "*Este relatório foi enviado anonimamente pelo botão de suporte do PBL.*",
      ].join("\n");

      const ghResponse = await fetch(
        `https://api.github.com/repos/${GITHUB_REPO}/issues`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${env.GITHUB_TOKEN}`,
            "Content-Type": "application/json",
            "User-Agent": "PBL-Log-Reporter/1.0",
            Accept: "application/vnd.github.v3+json",
          },
          body: JSON.stringify({
            title: issueTitle,
            body: issueBody,
            labels: ["bug", "auto-report"],
          }),
        },
      );

      if (!ghResponse.ok) {
        const ghError = await ghResponse.text();
        console.error("[PBL Worker] GitHub API error:", ghError);
        return jsonResponse(
          { error: "Falha ao criar relatório no GitHub" },
          502,
          corsHeaders,
        );
      }

      const issue = await ghResponse.json();

      return jsonResponse(
        {
          success: true,
          message:
            "Relatório enviado com sucesso! Obrigado por ajudar a melhorar o PBL.",
          issueNumber: issue.number,
        },
        200,
        corsHeaders,
      );
    } catch (err) {
      console.error("[PBL Worker] Error:", err);
      return jsonResponse(
        { error: "Requisição inválida ou erro interno" },
        400,
        corsHeaders,
      );
    }
  },
};

function jsonResponse(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
