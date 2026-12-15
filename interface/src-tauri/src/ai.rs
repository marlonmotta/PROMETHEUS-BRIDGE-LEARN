//! # Módulo AI - Bridge de comunicação com provedores de IA
//!
//! Implementa um "bridge" unificado que abstrai as diferenças de API entre
//! os diversos provedores suportados. Cada provedor tem seu próprio formato
//! de request/response, mas todos recebem os mesmos parâmetros do frontend.
//!
//! ## Provedores suportados
//! | Provedor   | Tipo         | Endpoint                                    |
//! |-----------|-------------|---------------------------------------------|
//! | Ollama     | Local        | `localhost:11434/api/chat`                  |
//! | OpenAI     | Cloud        | `api.openai.com/v1/chat/completions`        |
//! | Anthropic  | Cloud        | `api.anthropic.com/v1/messages`             |
//! | Gemini     | Cloud        | `generativelanguage.googleapis.com/v1beta`  |
//! | OpenRouter | Cloud (proxy)| `openrouter.ai/api/v1/chat/completions`     |
//! | Groq       | Cloud        | `api.groq.com/openai/v1/chat/completions`   |

use serde::Serialize;
use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::LazyLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Resultado do mini teste de conexão com um provedor/modelo de IA.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub model: String,
}

/// Cliente HTTP para o mini teste de conexão (timeout 20s).
static MODEL_TEST_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(20))
        .build()
        .expect("Falha ao inicializar cliente HTTP para teste de conexão")
});

/// Metadados de custo por 1M de tokens (USD), quando fornecidos pela distribuidora.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ModelPricingDto {
    #[serde(rename = "inputPer1M", skip_serializing_if = "Option::is_none")]
    pub input_per1_m: Option<f64>,
    #[serde(rename = "outputPer1M", skip_serializing_if = "Option::is_none")]
    pub output_per1_m: Option<f64>,
}

/// Modelo retornado dinamicamente pela API de um provedor de IA.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProviderModelDto {
    pub id: String,
    pub name: String,
    pub provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub supports_vision: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pricing: Option<ModelPricingDto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_free: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<u64>,
}

/// Cliente HTTP com timeout moderado (10s) para descoberta de modelos.
static MODEL_LIST_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
        .expect("Falha ao inicializar cliente HTTP para listagem de modelos")
});

/// Cliente HTTP reutilizável para chamadas de IA (timeout 120s).
/// Evita recriação de connection pool + TLS a cada chamada.
static AI_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .expect("Falha ao inicializar cliente HTTP para IA")
});

/// Cliente HTTP com timeout curto (2s) para health check do Ollama.
static OLLAMA_CHECK_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
        .expect("Falha ao inicializar cliente HTTP para Ollama check")
});

/// Timestamp (ms) da última chamada invoke_ai - para rate limiting
static LAST_INVOKE_MS: AtomicU64 = AtomicU64::new(0);
/// Intervalo mínimo entre chamadas de IA (ms)
const MIN_INVOKE_INTERVAL_MS: u64 = 3000;
/// Tamanho máximo de imagem aceita para OCR via Vision (20 MB)
const MAX_IMAGE_BYTES: u64 = 20 * 1024 * 1024;

/// Valida e normaliza a URL base do servidor Ollama local.
/// Aceita apenas loopback (`localhost`, `127.0.0.1`, `[::1]`) em HTTP/HTTPS para prevenir SSRF.
fn resolve_ollama_base_url(ollama_url: Option<&str>) -> Result<String, String> {
    let raw = ollama_url.map(str::trim).unwrap_or("");
    if raw.is_empty() {
        return Ok(OLLAMA_HEALTH_URL.to_string());
    }

    let parsed = reqwest::Url::parse(raw).map_err(|_| {
        "URL do Ollama inválida. Use um endereço local como http://localhost:11434".to_string()
    })?;

    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("URL do Ollama deve usar HTTP ou HTTPS".to_string());
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("URL do Ollama não pode conter credenciais".to_string());
    }
    if parsed.query().is_some() || parsed.fragment().is_some() {
        return Err("URL do Ollama não pode conter query string ou fragmento".to_string());
    }

    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let is_loopback = matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]" | "::1");
    if !is_loopback {
        return Err(
            "Por segurança, a URL do Ollama deve apontar apenas para localhost ou 127.0.0.1"
                .to_string(),
        );
    }

    let normalized_host = if host == "::1" {
        "[::1]"
    } else {
        host.as_str()
    };
    let port_part = parsed.port().map(|p| format!(":{p}")).unwrap_or_default();
    Ok(format!(
        "{}://{}{}",
        parsed.scheme(),
        normalized_host,
        port_part
    ))
}

/// Valida o nome do modelo Gemini antes de interpolar no path da URL da API.
/// Impede injeção de path traversal, query string ou caracteres especiais.
fn validate_gemini_model(model: &str) -> Result<(), String> {
    if model.is_empty()
        || model.contains("..")
        || !model
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    {
        return Err("Nome de modelo Gemini inválido".to_string());
    }
    Ok(())
}

/// Tenta adquirir permissão para executar uma chamada de IA.
///
/// Retorna `Ok(())` se o intervalo mínimo desde a última chamada foi
/// respeitado, ou `Err(mensagem)` se for necessário aguardar.
/// Usa `compare_exchange` para garantir atomicidade sem race condition.
fn try_acquire_rate_limit() -> Result<(), String> {
    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64;
    loop {
        let last = LAST_INVOKE_MS.load(Ordering::Acquire);
        if last > 0 && now_ms.saturating_sub(last) < MIN_INVOKE_INTERVAL_MS {
            return Err("Aguarde alguns segundos antes de gerar novamente.".to_string());
        }
        if LAST_INVOKE_MS
            .compare_exchange(last, now_ms, Ordering::Release, Ordering::Relaxed)
            .is_ok()
        {
            return Ok(());
        }
    }
}

/// Executa uma requisição ao provedor de IA configurado.
///
/// # Parâmetros
/// - `mode`: `"offline"` (Ollama), `"online"` (API cloud) ou `"manual"`
/// - `provider`: identificador do provedor (ex: `"openai"`, `"anthropic"`)
/// - `api_key`: chave de API do provedor cloud
/// - `model`: nome do modelo a ser utilizado
/// - `system_prompt`: prompt de sistema da persona selecionada
/// - `user_content`: conteúdo do usuário a ser adaptado
///
/// # Erros
/// Retorna mensagem genérica ao frontend. Detalhes técnicos são logados no
/// console do backend via `eprintln!` para debugging sem expor informações
/// sensíveis ao usuário.
#[tauri::command]
pub async fn invoke_ai(
    mode: String,
    provider: String,
    api_key: String,
    model: String,
    system_prompt: String,
    user_content: String,
    ollama_url: Option<String>,
) -> Result<String, String> {
    try_acquire_rate_limit()?;

    let client = &*AI_CLIENT;

    if mode == "offline" || provider == "ollama" {
        let base = resolve_ollama_base_url(ollama_url.as_deref())?;
        let chat_url = format!("{base}/api/chat");
        return call_ollama(
            client,
            &model,
            &system_prompt,
            &user_content,
            Some(&chat_url),
        )
        .await;
    }

    if provider == "gemini" {
        return call_gemini(
            client,
            &api_key,
            &model,
            &system_prompt,
            &user_content,
            None,
        )
        .await;
    }

    if provider == "anthropic" {
        return call_anthropic(
            client,
            &api_key,
            &model,
            &system_prompt,
            &user_content,
            None,
        )
        .await;
    }

    call_openai_compatible(
        client,
        &provider,
        &api_key,
        &model,
        &system_prompt,
        &user_content,
        None,
    )
    .await
}

/// Verifica se o servidor Ollama está acessível no endereço configurado (padrão `localhost:11434`).
///
/// Faz um GET simples com timeout curto (2s) para não travar a UI.
/// Retorna `true` se o servidor responder, `false` caso contrário.
#[tauri::command]
pub async fn check_ollama(ollama_url: Option<String>) -> bool {
    let Ok(base) = resolve_ollama_base_url(ollama_url.as_deref()) else {
        return false;
    };
    OLLAMA_CHECK_CLIENT.get(&base).send().await.is_ok()
}

/// Executa um mini teste de conexão com o provedor e modelo selecionados
/// usando um prompt mínimo para confirmar chave, cota e disponibilidade do modelo.
#[tauri::command]
pub async fn test_ai_connection(
    mode: String,
    provider: String,
    api_key: String,
    model: String,
    ollama_url: Option<String>,
) -> Result<ConnectionTestResult, String> {
    let client = &*MODEL_TEST_CLIENT;
    run_connection_test(
        client,
        &mode,
        &provider,
        api_key.trim(),
        model.trim(),
        ollama_url.as_deref(),
        None,
    )
    .await
}

fn default_model_for_provider(mode: &str, provider: &str) -> &'static str {
    if mode == "offline" || provider == "ollama" {
        return "llama3";
    }
    match provider {
        "gemini" => "gemini-2.5-flash",
        "anthropic" => "claude-sonnet-4-6",
        "groq" => "llama-3.3-70b-versatile",
        "openrouter" => "anthropic/claude-sonnet-4.6",
        _ => "gpt-5.4",
    }
}

async fn run_connection_test(
    client: &reqwest::Client,
    mode: &str,
    provider: &str,
    api_key: &str,
    model: &str,
    ollama_url: Option<&str>,
    base_url_override: Option<&str>,
) -> Result<ConnectionTestResult, String> {
    let effective_model = if model.is_empty() {
        default_model_for_provider(mode, provider)
    } else {
        model
    };
    let ping_prompt = "Reply with only: OK";
    let start = Instant::now();

    if mode == "offline" || provider == "ollama" {
        let chat_url = match base_url_override {
            Some(u) => u.to_string(),
            None => format!("{}/api/chat", resolve_ollama_base_url(ollama_url)?),
        };
        let body = serde_json::json!({
            "model": effective_model,
            "stream": false,
            "options": { "num_predict": 16 },
            "messages": [{ "role": "user", "content": ping_prompt }]
        });
        send_and_parse(
            client.post(&chat_url).json(&body),
            "/message/content",
            "Ollama",
        )
        .await?;
    } else {
        if api_key.is_empty() {
            return Err("Informe uma API key antes de testar a conexão.".to_string());
        }
        if provider == "gemini" {
            validate_gemini_model(effective_model)?;
            let url = match base_url_override {
                Some(u) => format!("{}/{}:generateContent", u, effective_model),
                None => format!("{}/{}:generateContent", GEMINI_BASE_URL, effective_model),
            };
            let body = serde_json::json!({
                "contents": [{ "role": "user", "parts": [{ "text": ping_prompt }] }],
                "generationConfig": { "maxOutputTokens": 256 }
            });
            send_and_parse(
                client
                    .post(&url)
                    .header("x-goog-api-key", api_key)
                    .json(&body),
                "/candidates/0/content/parts/0/text",
                "Gemini",
            )
            .await?;
        } else if provider == "anthropic" {
            let url = base_url_override.unwrap_or(ANTHROPIC_URL);
            let body = serde_json::json!({
                "model": effective_model,
                "max_tokens": 16,
                "messages": [{ "role": "user", "content": ping_prompt }]
            });
            send_and_parse(
                client
                    .post(url)
                    .header("x-api-key", api_key)
                    .header("anthropic-version", "2023-06-01")
                    .json(&body),
                "/content/0/text",
                "Anthropic",
            )
            .await?;
        } else {
            let url = base_url_override.unwrap_or_else(|| openai_compatible_url(provider));
            let body = serde_json::json!({
                "model": effective_model,
                "messages": [{ "role": "user", "content": ping_prompt }]
            });
            send_and_parse(
                client.post(url).bearer_auth(api_key).json(&body),
                "/choices/0/message/content",
                provider,
            )
            .await?;
        }
    }

    Ok(ConnectionTestResult {
        ok: true,
        latency_ms: start.elapsed().as_millis() as u64,
        model: effective_model.to_string(),
    })
}

/// Consulta a API oficial da distribuidora configurada (ou Ollama local) e retorna
/// os modelos disponíveis para a chave/instância atual.
#[tauri::command]
pub async fn list_models(
    provider: String,
    api_key: String,
    ollama_url: Option<String>,
) -> Result<Vec<ProviderModelDto>, String> {
    let client = &*MODEL_LIST_CLIENT;
    let trimmed_key = api_key.trim();

    match provider.as_str() {
        "ollama" => {
            let base = resolve_ollama_base_url(ollama_url.as_deref())?;
            let tags_url = format!("{base}/api/tags");
            fetch_ollama_models(client, Some(&tags_url)).await
        }
        "openai" => {
            if trimmed_key.is_empty() {
                return Err("AUTH_ERROR: API key ausente para OpenAI".to_string());
            }
            fetch_openai_like_models(client, "openai", trimmed_key, None).await
        }
        "groq" => {
            if trimmed_key.is_empty() {
                return Err("AUTH_ERROR: API key ausente para Groq".to_string());
            }
            fetch_openai_like_models(client, "groq", trimmed_key, None).await
        }
        "anthropic" => {
            if trimmed_key.is_empty() {
                return Err("AUTH_ERROR: API key ausente para Anthropic".to_string());
            }
            fetch_anthropic_models(client, trimmed_key, None).await
        }
        "gemini" => {
            if trimmed_key.is_empty() {
                return Err("AUTH_ERROR: API key ausente para Gemini".to_string());
            }
            fetch_gemini_models(client, trimmed_key, None).await
        }
        "openrouter" => fetch_openrouter_models(client, trimmed_key, None).await,
        other => Err(format!("Provedor desconhecido: {other}")),
    }
}

// ─── Endpoints dos provedores (P4: centralizados como constantes) ────────────

const OLLAMA_CHAT_URL: &str = "http://localhost:11434/api/chat";
const OLLAMA_HEALTH_URL: &str = "http://localhost:11434";
const OLLAMA_TAGS_URL: &str = "http://localhost:11434/api/tags";
const GEMINI_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";
const GEMINI_MODELS_URL: &str =
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=100";
const ANTHROPIC_URL: &str = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_MODELS_URL: &str = "https://api.anthropic.com/v1/models?limit=100";
const OPENAI_URL: &str = "https://api.openai.com/v1/chat/completions";
const OPENAI_MODELS_URL: &str = "https://api.openai.com/v1/models";
const OPENROUTER_URL: &str = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODELS_URL: &str = "https://openrouter.ai/api/v1/models";
const GROQ_URL: &str = "https://api.groq.com/openai/v1/chat/completions";
const GROQ_MODELS_URL: &str = "https://api.groq.com/openai/v1/models";

/// Envia uma request GET de listagem e retorna o JSON parseado.
/// Diferencia erros de autenticação (401/403) com prefixo `AUTH_ERROR:`.
async fn send_and_parse_json(
    request: reqwest::RequestBuilder,
    provider_name: &str,
) -> Result<Value, String> {
    let resp = request.send().await.map_err(|e| {
        log::error!("[PBL] Erro ao listar modelos do {provider_name}: {e}");
        format!("Não foi possível conectar ao {provider_name}")
    })?;
    let status = resp.status();
    if status.as_u16() == 401 || status.as_u16() == 403 {
        let body = resp.text().await.unwrap_or_default();
        log::warn!("[PBL] Falha de autenticação ao listar modelos do {provider_name} (HTTP {status}): {body}");
        return Err(format!(
            "AUTH_ERROR: HTTP {} do {}",
            status.as_u16(),
            provider_name
        ));
    }
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        log::error!("[PBL] {provider_name} retornou HTTP {status} ao listar modelos: {body}");
        return Err(format!("Erro {} do {}", status.as_u16(), provider_name));
    }
    resp.json::<Value>().await.map_err(|e| {
        log::error!("[PBL] Erro ao parsear modelos do {provider_name}: {e}");
        format!("Resposta do {provider_name} em formato inesperado")
    })
}

/// Converte prefixo ISO-8601 (`YYYY-MM-DD...`) para timestamp UNIX (segundos) sem dependências externas.
fn parse_iso_date_to_unix(iso: &str) -> Option<u64> {
    let date_part = iso.get(..10)?;
    let mut parts = date_part.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if !(1970..=2100).contains(&y) || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    // Algoritmo de Howard Hinnant para dias desde 1970-01-01
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = (y_adj - era * 400) as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) as u64 + 2) / 5 + (d as u64) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + (doe as i64) - 719_468;
    if days < 0 {
        None
    } else {
        Some((days as u64) * 86_400)
    }
}

async fn fetch_ollama_models(
    client: &reqwest::Client,
    base_url: Option<&str>,
) -> Result<Vec<ProviderModelDto>, String> {
    let url = base_url.unwrap_or(OLLAMA_TAGS_URL);
    let json = send_and_parse_json(client.get(url), "Ollama").await?;
    let Some(arr) = json.get("models").and_then(|v| v.as_array()) else {
        return Ok(Vec::new());
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(name) = item.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let param_size = item
            .pointer("/details/parameter_size")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty());
        let display_name = match param_size {
            Some(ps) => format!("{name} ({ps})"),
            None => name.to_string(),
        };
        let size_bytes = item.get("size").and_then(|v| v.as_u64());
        out.push(ProviderModelDto {
            id: name.to_string(),
            name: display_name,
            provider: "ollama".to_string(),
            context_window: None,
            supports_vision: None,
            pricing: None,
            is_free: Some(true),
            size_bytes,
            created_at: None,
        });
    }
    Ok(out)
}

async fn fetch_openai_like_models(
    client: &reqwest::Client,
    provider: &str,
    api_key: &str,
    base_url: Option<&str>,
) -> Result<Vec<ProviderModelDto>, String> {
    let default_url = if provider == "groq" {
        GROQ_MODELS_URL
    } else {
        OPENAI_MODELS_URL
    };
    let url = base_url.unwrap_or(default_url);
    let provider_label = if provider == "groq" { "Groq" } else { "OpenAI" };
    let json = send_and_parse_json(client.get(url).bearer_auth(api_key), provider_label).await?;
    let Some(arr) = json.get("data").and_then(|v| v.as_array()) else {
        return Ok(Vec::new());
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        if item.get("active").and_then(|v| v.as_bool()) == Some(false) {
            continue;
        }
        let Some(id) = item.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let context_window = item.get("context_window").and_then(|v| v.as_u64());
        let created_at = item.get("created").and_then(|v| v.as_u64());
        out.push(ProviderModelDto {
            id: id.to_string(),
            name: id.to_string(),
            provider: provider.to_string(),
            context_window,
            supports_vision: None,
            pricing: None,
            is_free: None,
            size_bytes: None,
            created_at,
        });
    }
    Ok(out)
}

async fn fetch_anthropic_models(
    client: &reqwest::Client,
    api_key: &str,
    base_url: Option<&str>,
) -> Result<Vec<ProviderModelDto>, String> {
    let url = base_url.unwrap_or(ANTHROPIC_MODELS_URL);
    let req = client
        .get(url)
        .header("x-api-key", api_key)
        .header("anthropic-version", "2023-06-01");
    let json = send_and_parse_json(req, "Anthropic").await?;
    let Some(arr) = json.get("data").and_then(|v| v.as_array()) else {
        return Ok(Vec::new());
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(id) = item.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let name = item
            .get("display_name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(id);
        let created_at = item
            .get("created_at")
            .and_then(|v| v.as_str())
            .and_then(parse_iso_date_to_unix);
        out.push(ProviderModelDto {
            id: id.to_string(),
            name: name.to_string(),
            provider: "anthropic".to_string(),
            context_window: None,
            supports_vision: None,
            pricing: None,
            is_free: None,
            size_bytes: None,
            created_at,
        });
    }
    Ok(out)
}

async fn fetch_gemini_models(
    client: &reqwest::Client,
    api_key: &str,
    base_url: Option<&str>,
) -> Result<Vec<ProviderModelDto>, String> {
    let url = base_url.unwrap_or(GEMINI_MODELS_URL);
    let req = client.get(url).header("x-goog-api-key", api_key);
    let json = send_and_parse_json(req, "Gemini").await?;
    let Some(arr) = json.get("models").and_then(|v| v.as_array()) else {
        return Ok(Vec::new());
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let supports_generate = item
            .get("supportedGenerationMethods")
            .and_then(|v| v.as_array())
            .map(|methods| {
                methods
                    .iter()
                    .any(|m| m.as_str() == Some("generateContent"))
            })
            .unwrap_or(false);
        if !supports_generate {
            continue;
        }
        let Some(raw_name) = item.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let id = raw_name.strip_prefix("models/").unwrap_or(raw_name);
        let display_name = item
            .get("displayName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(id);
        let context_window = item.get("inputTokenLimit").and_then(|v| v.as_u64());
        out.push(ProviderModelDto {
            id: id.to_string(),
            name: display_name.to_string(),
            provider: "gemini".to_string(),
            context_window,
            supports_vision: None,
            pricing: None,
            is_free: None,
            size_bytes: None,
            created_at: None,
        });
    }
    Ok(out)
}

async fn fetch_openrouter_models(
    client: &reqwest::Client,
    api_key: &str,
    base_url: Option<&str>,
) -> Result<Vec<ProviderModelDto>, String> {
    let url = base_url.unwrap_or(OPENROUTER_MODELS_URL);
    let mut req = client.get(url);
    if !api_key.is_empty() {
        req = req.bearer_auth(api_key);
    }
    let json = send_and_parse_json(req, "OpenRouter").await?;
    let Some(arr) = json.get("data").and_then(|v| v.as_array()) else {
        return Ok(Vec::new());
    };

    let parse_per_1m = |val: Option<&Value>| -> Option<f64> {
        let per_token: f64 = val.and_then(|v| {
            v.as_str()
                .and_then(|s| s.parse::<f64>().ok())
                .or_else(|| v.as_f64())
        })?;
        if per_token < 0.0 || !per_token.is_finite() {
            return None;
        }
        Some(per_token * 1_000_000.0)
    };

    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(id) = item.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(id);
        let context_window = item.get("context_length").and_then(|v| v.as_u64());
        let supports_vision = item
            .pointer("/architecture/input_modalities")
            .and_then(|v| v.as_array())
            .map(|mods| mods.iter().any(|m| m.as_str() == Some("image")));
        let input_per_1m = parse_per_1m(item.pointer("/pricing/prompt"));
        let output_per_1m = parse_per_1m(item.pointer("/pricing/completion"));
        let is_free = Some(
            id.ends_with(":free") || (input_per_1m == Some(0.0) && output_per_1m == Some(0.0)),
        );
        let pricing = if input_per_1m.is_some() || output_per_1m.is_some() {
            Some(ModelPricingDto {
                input_per1_m: input_per_1m,
                output_per1_m: output_per_1m,
            })
        } else {
            None
        };
        let created_at = item.get("created").and_then(|v| v.as_u64());

        out.push(ProviderModelDto {
            id: id.to_string(),
            name: name.to_string(),
            provider: "openrouter".to_string(),
            context_window,
            supports_vision,
            pricing,
            is_free,
            size_bytes: None,
            created_at,
        });
    }
    Ok(out)
}

// ─── Helper genérico: send + parse + extract (P3: elimina duplicação) ────────

/// Formata erros HTTP dos provedores de IA com diagnóstico claro para o usuário,
/// preservando o código HTTP e sem expor dados sensíveis.
fn format_http_error(code: u16, provider_name: &str, body: &str) -> String {
    let lower = body.to_ascii_lowercase();
    match code {
        401 | 403 => format!(
            "Erro {code} do {provider_name}: chave de API inválida ou sem permissão."
        ),
        404 => format!(
            "Erro 404 do {provider_name}: modelo não encontrado ou indisponível para sua conta."
        ),
        429 => {
            if lower.contains("limit: 0")
                || lower.contains("limit:0")
                || lower.contains("free_tier")
            {
                format!(
                    "Erro 429 do {provider_name}: este modelo não tem cota gratuita ativa na sua conta. Tente um modelo mais leve (ex.: gemini-2.5-flash) ou ative o faturamento."
                )
            } else {
                format!(
                    "Erro 429 do {provider_name}: limite de requisições ou cota excedido. Aguarde cerca de 1 minuto ou escolha um modelo mais leve (ex.: flash/mini)."
                )
            }
        }
        500 | 502 | 503 | 504 => format!(
            "Erro {code} do {provider_name}: serviço temporariamente indisponível. Tente novamente em instantes."
        ),
        _ => format!("Erro {code} do {provider_name}"),
    }
}

/// Envia uma request HTTP preparada, parseia o JSON de resposta, e extrai
/// o texto na posição indicada por `response_pointer`.
///
/// Encapsula o padrão repetido em todas as funções `call_*`:
/// ```text
/// send() → json() → pointer() → as_str()
/// ```
async fn send_and_parse(
    request: reqwest::RequestBuilder,
    response_pointer: &str,
    provider_name: &str,
) -> Result<String, String> {
    let resp = request.send().await.map_err(|e| {
        log::error!("[PBL] Erro na requisição ao {provider_name}: {e}");
        format!("Não foi possível conectar ao {}", provider_name)
    })?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        log::error!("[PBL] {provider_name} retornou HTTP {status}: {body}");
        return Err(format_http_error(status.as_u16(), provider_name, &body));
    }
    let j: Value = resp.json().await.map_err(|e| {
        log::error!("[PBL] Erro ao parsear resposta do {provider_name}: {e}");
        format!("Resposta do {} em formato inesperado", provider_name)
    })?;
    j.pointer(response_pointer)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| {
            format!(
                "Não foi possível extrair o conteúdo da resposta do {}",
                provider_name
            )
        })
}

/// Retorna a URL base para provedores compatíveis com a API do OpenAI.
fn openai_compatible_url(provider: &str) -> &'static str {
    match provider {
        "openrouter" => OPENROUTER_URL,
        "groq" => GROQ_URL,
        _ => OPENAI_URL,
    }
}

// ─── Funções internas por provedor ──────────────────────────────────────────

async fn call_ollama(
    client: &reqwest::Client,
    model: &str,
    system_prompt: &str,
    user_content: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let url = base_url.unwrap_or(OLLAMA_CHAT_URL);
    let m = if model.is_empty() { "llama3" } else { model };
    let body = serde_json::json!({
        "model": m,
        "stream": false,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user",   "content": user_content }
        ]
    });
    send_and_parse(client.post(url).json(&body), "/message/content", "Ollama").await
}

/// Extrai o texto final da resposta do Gemini, ignorando partes de raciocínio
/// interno (`"thought": true`) presentes em modelos como Gemini 2.5/3.
fn extract_gemini_text(json: &Value) -> Option<String> {
    let parts = json.pointer("/candidates/0/content/parts")?.as_array()?;
    let visible: String = parts
        .iter()
        .filter(|p| p.get("thought").and_then(|v| v.as_bool()) != Some(true))
        .filter_map(|p| p.get("text").and_then(|v| v.as_str()))
        .collect::<Vec<_>>()
        .join("");
    if !visible.is_empty() {
        return Some(visible);
    }
    parts
        .first()
        .and_then(|p| p.get("text"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
}

async fn call_gemini(
    client: &reqwest::Client,
    api_key: &str,
    model: &str,
    system_prompt: &str,
    user_content: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let m = if model.is_empty() {
        "gemini-2.5-flash"
    } else {
        model
    };
    validate_gemini_model(m)?;
    let url = match base_url {
        Some(u) => format!("{}/{}:generateContent", u, m),
        None => format!("{}/{}:generateContent", GEMINI_BASE_URL, m),
    };
    let body = serde_json::json!({
        "contents": [
            { "role": "user", "parts": [{ "text": user_content }] }
        ],
        "systemInstruction": {
            "parts": [{ "text": system_prompt }]
        },
        "generationConfig": { "maxOutputTokens": 8192 }
    });
    let resp = client
        .post(&url)
        .header("x-goog-api-key", api_key)
        .json(&body)
        .send()
        .await
        .map_err(|e| {
            log::error!("[PBL] Erro na requisição ao Gemini: {e}");
            "Não foi possível conectar ao Gemini".to_string()
        })?;
    let status = resp.status();
    if !status.is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        log::error!("[PBL] Gemini retornou HTTP {status}: {err_body}");
        return Err(format_http_error(status.as_u16(), "Gemini", &err_body));
    }
    let j: Value = resp.json().await.map_err(|e| {
        log::error!("[PBL] Erro ao parsear resposta do Gemini: {e}");
        "Resposta do Gemini em formato inesperado".to_string()
    })?;
    extract_gemini_text(&j)
        .ok_or_else(|| "Não foi possível extrair o conteúdo da resposta do Gemini".to_string())
}

async fn call_anthropic(
    client: &reqwest::Client,
    api_key: &str,
    model: &str,
    system_prompt: &str,
    user_content: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let url = base_url.unwrap_or(ANTHROPIC_URL);
    let m = if model.is_empty() {
        "claude-sonnet-4-6"
    } else {
        model
    };
    let body = serde_json::json!({
        "model": m,
        "max_tokens": 8192,
        "system": system_prompt,
        "messages": [{ "role": "user", "content": user_content }]
    });
    send_and_parse(
        client
            .post(url)
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01")
            .json(&body),
        "/content/0/text",
        "Anthropic",
    )
    .await
}

async fn call_openai_compatible(
    client: &reqwest::Client,
    provider: &str,
    api_key: &str,
    model: &str,
    system_prompt: &str,
    user_content: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let url = base_url.unwrap_or_else(|| openai_compatible_url(provider));
    let m = if model.is_empty() { "gpt-5.4" } else { model };
    let body = serde_json::json!({
        "model": m,
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user",   "content": user_content }
        ]
    });
    send_and_parse(
        client.post(url).bearer_auth(api_key).json(&body),
        "/choices/0/message/content",
        provider,
    )
    .await
}

/// Extrai texto de uma imagem usando IA com capacidade de visão.
///
/// Lê o arquivo de imagem, codifica em base64, e envia para o provedor
/// de IA configurado com um prompt de extração de texto.
///
/// # Formatos suportados
/// JPG, PNG, WEBP, GIF
///
/// # Requer
/// Provedor com suporte a vision (GPT-4o, Gemini, Claude 3, LLaVA)
#[tauri::command]
pub async fn extract_image_text(
    path: String,
    provider: String,
    api_key: String,
    model: String,
    mode: String,
    ollama_url: Option<String>,
) -> Result<String, String> {
    use base64::Engine;

    try_acquire_rate_limit()?;

    let metadata = std::fs::metadata(&path).map_err(|e| {
        log::error!("[PBL] Erro ao ler metadados da imagem: {e}");
        "Não foi possível acessar o arquivo de imagem".to_string()
    })?;
    if metadata.len() > MAX_IMAGE_BYTES {
        return Err("A imagem excede o limite máximo de 20MB".to_string());
    }

    let bytes = std::fs::read(&path).map_err(|e| {
        log::error!("[PBL] Erro ao ler imagem: {e}");
        "Não foi possível ler o arquivo de imagem".to_string()
    })?;

    let ext = std::path::Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    let mime = match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        _ => return Err(format!("Formato de imagem '{}' não suportado", ext)),
    };

    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);

    let ocr_prompt = "Extraia TODO o texto contido nesta imagem. Mantenha a formatação original o mais fielmente possível (títulos, numeração, alternativas a/b/c/d, espaçamentos). Retorne APENAS o texto extraído, sem comentários adicionais.";

    let client = &*AI_CLIENT;

    if mode == "offline" || provider == "ollama" {
        let base = resolve_ollama_base_url(ollama_url.as_deref())?;
        let chat_url = format!("{base}/api/chat");
        call_ollama_vision(client, &model, ocr_prompt, &b64, Some(&chat_url)).await
    } else if provider == "gemini" {
        call_gemini_vision(client, &api_key, &model, ocr_prompt, mime, &b64, None).await
    } else if provider == "anthropic" {
        call_anthropic_vision(client, &api_key, &model, ocr_prompt, mime, &b64, None).await
    } else {
        call_openai_vision(
            client, &provider, &api_key, &model, ocr_prompt, mime, &b64, None,
        )
        .await
    }
}

// ─── Vision-specific API calls ──────────────────────────────────────────────

async fn call_ollama_vision(
    client: &reqwest::Client,
    model: &str,
    prompt: &str,
    image_b64: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let url = base_url.unwrap_or(OLLAMA_CHAT_URL);
    let m = if model.is_empty() { "llava" } else { model };
    let body = serde_json::json!({
        "model": m,
        "stream": false,
        "messages": [{
            "role": "user",
            "content": prompt,
            "images": [image_b64]
        }]
    });
    send_and_parse(
        client.post(url).json(&body),
        "/message/content",
        "Ollama (vision)",
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn call_openai_vision(
    client: &reqwest::Client,
    provider: &str,
    api_key: &str,
    model: &str,
    prompt: &str,
    mime: &str,
    image_b64: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let url = base_url.unwrap_or_else(|| openai_compatible_url(provider));
    let m = if model.is_empty() { "gpt-5.4" } else { model };
    let body = serde_json::json!({
        "model": m,
        "messages": [{
            "role": "user",
            "content": [
                { "type": "text", "text": prompt },
                {
                    "type": "image_url",
                    "image_url": {
                        "url": format!("data:{};base64,{}", mime, image_b64)
                    }
                }
            ]
        }],
        "max_tokens": 4096
    });
    send_and_parse(
        client.post(url).bearer_auth(api_key).json(&body),
        "/choices/0/message/content",
        provider,
    )
    .await
}

async fn call_gemini_vision(
    client: &reqwest::Client,
    api_key: &str,
    model: &str,
    prompt: &str,
    mime: &str,
    image_b64: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let m = if model.is_empty() {
        "gemini-2.5-flash"
    } else {
        model
    };
    validate_gemini_model(m)?;
    let url = match base_url {
        Some(u) => format!("{}/{}:generateContent", u, m),
        None => format!("{}/{}:generateContent", GEMINI_BASE_URL, m),
    };
    let body = serde_json::json!({
        "contents": [{
            "parts": [
                { "text": prompt },
                {
                    "inlineData": {
                        "mimeType": mime,
                        "data": image_b64
                    }
                }
            ]
        }],
        "generationConfig": { "maxOutputTokens": 4096 }
    });
    send_and_parse(
        client
            .post(&url)
            .header("x-goog-api-key", api_key)
            .json(&body),
        "/candidates/0/content/parts/0/text",
        "Gemini (vision)",
    )
    .await
}

async fn call_anthropic_vision(
    client: &reqwest::Client,
    api_key: &str,
    model: &str,
    prompt: &str,
    mime: &str,
    image_b64: &str,
    base_url: Option<&str>,
) -> Result<String, String> {
    let url = base_url.unwrap_or(ANTHROPIC_URL);
    let m = if model.is_empty() {
        "claude-sonnet-4-6"
    } else {
        model
    };
    let body = serde_json::json!({
        "model": m,
        "max_tokens": 4096,
        "messages": [{
            "role": "user",
            "content": [
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": mime,
                        "data": image_b64
                    }
                },
                { "type": "text", "text": prompt }
            ]
        }]
    });
    send_and_parse(
        client
            .post(url)
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01")
            .json(&body),
        "/content/0/text",
        "Anthropic (vision)",
    )
    .await
}

// ─── Testes unitários ───────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use httpmock::prelude::*;
    use std::sync::atomic::Ordering;

    /// Cria um cliente reqwest sem timeout para testes com httpmock.
    fn test_client() -> reqwest::Client {
        reqwest::Client::builder().build().unwrap()
    }

    // ── Rate limiting ──────────────────────────────────────────────────────

    #[test]
    fn rate_limit_primeira_chamada_eh_aceita() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        assert!(try_acquire_rate_limit().is_ok());
    }

    #[test]
    fn rate_limit_segunda_chamada_imediatamente_rejeitada() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        assert!(try_acquire_rate_limit().is_ok());
        let result = try_acquire_rate_limit();
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Aguarde alguns segundos"));
    }

    #[test]
    fn rate_limit_chamada_apos_intervalo_eh_aceita() {
        // Simula última chamada há 4 segundos
        let past = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_millis() as u64
            - 4000;
        LAST_INVOKE_MS.store(past, Ordering::SeqCst);
        assert!(try_acquire_rate_limit().is_ok());
    }

    // ── Provider dispatch ──────────────────────────────────────────────────

    #[tokio::test]
    async fn invoke_ai_offline_despacha_para_ollama() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/chat")
                .body_contains(r#""model":"llama3""#)
                .body_contains(r#""stream":false"#);
            then.status(200).json_body(serde_json::json!({
                "message": { "content": "resposta do ollama" }
            }));
        });

        let client = test_client();
        // Não podemos injetar o cliente facilmente, mas testamos a rota
        // via call_ollama diretamente.
        let result = call_ollama(
            &client,
            "",
            "prompt sistema",
            "conteudo usuario",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "resposta do ollama");
        mock.assert();
    }

    #[tokio::test]
    async fn call_ollama_monta_payload_correto() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/chat")
                .body_contains(r#""model":"meu-modelo""#)
                .body_contains(r#""role":"system""#)
                .body_contains(r#""content":"instrucoes do sistema""#)
                .body_contains(r#""role":"user""#)
                .body_contains(r#""content":"conteudo do aluno""#);
            then.status(200).json_body(serde_json::json!({
                "message": { "content": "texto adaptado" }
            }));
        });

        let client = test_client();
        let result = call_ollama(
            &client,
            "meu-modelo",
            "instrucoes do sistema",
            "conteudo do aluno",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_ollama_usa_fallback_modelo_vazio() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/chat")
                .body_contains(r#""model":"llama3""#);
            then.status(200).json_body(serde_json::json!({
                "message": { "content": "ok" }
            }));
        });

        let client = test_client();
        let result = call_ollama(
            &client,
            "",
            "sistema",
            "usuario",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_ollama_propaga_erro_http() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST).path("/api/chat");
            then.status(500).body("erro interno");
        });

        let client = test_client();
        let result = call_ollama(
            &client,
            "llama3",
            "sistema",
            "usuario",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Erro 500"));
    }

    #[tokio::test]
    async fn call_ollama_resposta_json_invalido_retorna_erro() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST).path("/api/chat");
            then.status(200).body("não é json");
        });

        let client = test_client();
        let result = call_ollama(
            &client,
            "llama3",
            "sistema",
            "usuario",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("formato inesperado"));
    }

    #[tokio::test]
    async fn call_ollama_campo_content_ausente_retorna_erro() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST).path("/api/chat");
            then.status(200).json_body(serde_json::json!({
                "message": { "not_content": "campo errado" }
            }));
        });

        let client = test_client();
        let result = call_ollama(
            &client,
            "llama3",
            "sistema",
            "usuario",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_err());
        assert!(result
            .unwrap_err()
            .contains("Não foi possível extrair o conteúdo"));
    }

    // ── Gemini ─────────────────────────────────────────────────────────────

    #[tokio::test]
    async fn call_gemini_monta_payload_correto() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/gemini-pro:generateContent")
                .header("x-goog-api-key", "chave-google")
                .body_contains(r#""text":"conteudo usuario""#)
                .body_contains(r#""text":"sistema prompt""#)
                .body_contains(r#""maxOutputTokens":8192"#);
            then.status(200).json_body(serde_json::json!({
                "candidates": [{ "content": { "parts": [{ "text": "resposta gemini" }] } }]
            }));
        });

        let client = test_client();
        let result = call_gemini(
            &client,
            "chave-google",
            "gemini-pro",
            "sistema prompt",
            "conteudo usuario",
            Some(&server.url("")),
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "resposta gemini");
        mock.assert();
    }

    #[tokio::test]
    async fn call_gemini_usa_fallback_modelo_vazio() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).path("/gemini-2.5-flash:generateContent");
            then.status(200).json_body(serde_json::json!({
                "candidates": [{ "content": { "parts": [{ "text": "ok" }] } }]
            }));
        });

        let client = test_client();
        let result = call_gemini(
            &client,
            "key",
            "",
            "sistema",
            "usuario",
            Some(&server.url("")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_gemini_erro_http() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST);
            then.status(401).body("unauthorized");
        });

        let client = test_client();
        let result = call_gemini(
            &client,
            "chave-invalida",
            "gemini-pro",
            "sistema",
            "usuario",
            Some(&server.url("")),
        )
        .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Erro 401"));
    }

    #[tokio::test]
    async fn call_gemini_sem_candidates_retorna_vazio() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST);
            then.status(200).json_body(serde_json::json!({
                "candidates": []
            }));
        });

        let client = test_client();
        let result = call_gemini(
            &client,
            "key",
            "gemini-pro",
            "sistema",
            "usuario",
            Some(&server.url("")),
        )
        .await;
        assert!(result.is_err());
        assert!(result
            .unwrap_err()
            .contains("Não foi possível extrair o conteúdo"));
    }

    // ── Anthropic ──────────────────────────────────────────────────────────

    #[tokio::test]
    async fn call_anthropic_monta_payload_e_headers_corretos() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/v1/messages")
                .header("x-api-key", "chave-claude")
                .header("anthropic-version", "2023-06-01")
                .body_contains(r#""model":"claude-3-opus""#)
                .body_contains(r#""max_tokens":8192"#)
                .body_contains(r#""system":"instrucoes""#)
                .body_contains(r#""content":"texto usuario""#);
            then.status(200).json_body(serde_json::json!({
                "content": [{ "text": "resposta claude" }]
            }));
        });

        let client = test_client();
        let result = call_anthropic(
            &client,
            "chave-claude",
            "claude-3-opus",
            "instrucoes",
            "texto usuario",
            Some(&server.url("/v1/messages")),
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "resposta claude");
        mock.assert();
    }

    #[tokio::test]
    async fn call_anthropic_usa_fallback_modelo_vazio() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .body_contains(r#""model":"claude-sonnet-4-6""#);
            then.status(200).json_body(serde_json::json!({
                "content": [{ "text": "ok" }]
            }));
        });

        let client = test_client();
        let result = call_anthropic(
            &client,
            "key",
            "",
            "sistema",
            "usuario",
            Some(&server.url("/v1/messages")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_anthropic_erro_http() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST);
            then.status(500).body("erro servidor");
        });

        let client = test_client();
        let result = call_anthropic(
            &client,
            "key",
            "claude",
            "sistema",
            "usuario",
            Some(&server.url("/v1/messages")),
        )
        .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Erro 500"));
    }

    // ── OpenAI-compatible ──────────────────────────────────────────────────

    #[tokio::test]
    async fn call_openai_compatible_monta_payload_correto() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .header("Authorization", "Bearer chave-openai")
                .body_contains(r#""model":"gpt-4o""#)
                .body_contains(r#""role":"system""#)
                .body_contains(r#""content":"sistema prompt""#)
                .body_contains(r#""role":"user""#)
                .body_contains(r#""content":"texto usuario""#);
            then.status(200).json_body(serde_json::json!({
                "choices": [{ "message": { "content": "resposta openai" } }]
            }));
        });

        let client = test_client();
        let result = call_openai_compatible(
            &client,
            "openai",
            "chave-openai",
            "gpt-4o",
            "sistema prompt",
            "texto usuario",
            Some(&server.url("/v1/chat/completions")),
        )
        .await;
        assert!(result.is_ok());
        assert_eq!(result.unwrap(), "resposta openai");
        mock.assert();
    }

    #[tokio::test]
    async fn call_openai_compatible_roteia_openrouter() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).path("/api/v1/chat/completions");
            then.status(200).json_body(serde_json::json!({
                "choices": [{ "message": { "content": "ok" } }]
            }));
        });

        let client = test_client();
        let result = call_openai_compatible(
            &client,
            "openrouter",
            "key",
            "gpt-4o",
            "sistema",
            "usuario",
            Some(&server.url("/api/v1/chat/completions")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_openai_compatible_roteia_groq() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).path("/openai/v1/chat/completions");
            then.status(200).json_body(serde_json::json!({
                "choices": [{ "message": { "content": "ok" } }]
            }));
        });

        let client = test_client();
        let result = call_openai_compatible(
            &client,
            "groq",
            "key",
            "llama3",
            "sistema",
            "usuario",
            Some(&server.url("/openai/v1/chat/completions")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_openai_compatible_usa_fallback_modelo_vazio() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).body_contains(r#""model":"gpt-5.4""#);
            then.status(200).json_body(serde_json::json!({
                "choices": [{ "message": { "content": "ok" } }]
            }));
        });

        let client = test_client();
        let result = call_openai_compatible(
            &client,
            "openai",
            "key",
            "",
            "sistema",
            "usuario",
            Some(&server.url("/v1/chat/completions")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_openai_compatible_erro_http_401() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST);
            then.status(401).body("invalid api key");
        });

        let client = test_client();
        let result = call_openai_compatible(
            &client,
            "openai",
            "chave-errada",
            "gpt-4o",
            "sistema",
            "usuario",
            Some(&server.url("/v1/chat/completions")),
        )
        .await;
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Erro 401"));
    }

    #[tokio::test]
    async fn call_openai_compatible_sem_choices_retorna_erro() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        server.mock(|when, then| {
            when.method(POST);
            then.status(200).json_body(serde_json::json!({
                "choices": []
            }));
        });

        let client = test_client();
        let result = call_openai_compatible(
            &client,
            "openai",
            "key",
            "gpt-4o",
            "sistema",
            "usuario",
            Some(&server.url("/v1/chat/completions")),
        )
        .await;
        assert!(result.is_err());
        assert!(result
            .unwrap_err()
            .contains("Não foi possível extrair o conteúdo"));
    }

    // ── Vision ─────────────────────────────────────────────────────────────

    #[tokio::test]
    async fn call_ollama_vision_monta_payload_com_imagens() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/api/chat")
                .body_contains(r#""role":"user""#)
                .body_contains(r#""images":["aW1hZ2Vt""#);
            then.status(200).json_body(serde_json::json!({
                "message": { "content": "texto extraido da imagem" }
            }));
        });

        let client = test_client();
        let result = call_ollama_vision(
            &client,
            "llava",
            "extraia o texto",
            "aW1hZ2Vt",
            Some(&server.url("/api/chat")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_ollama_vision_usa_fallback_modelo_vazio() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST).body_contains(r#""model":"llava""#);
            then.status(200).json_body(serde_json::json!({
                "message": { "content": "ok" }
            }));
        });

        let client = test_client();
        let result =
            call_ollama_vision(&client, "", "prompt", "b64", Some(&server.url("/api/chat"))).await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_gemini_vision_monta_payload_inline_data() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .body_contains(r#""inlineData""#)
                .body_contains(r#""mimeType":"image/png""#)
                .body_contains(r#""data":"b64data""#);
            then.status(200).json_body(serde_json::json!({
                "candidates": [{ "content": { "parts": [{ "text": "texto extraido" }] } }]
            }));
        });

        let client = test_client();
        let result = call_gemini_vision(
            &client,
            "key",
            "gemini-pro-vision",
            "prompt",
            "image/png",
            "b64data",
            Some(&server.url("")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_openai_vision_monta_payload_data_uri() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .body_contains(r#""type":"image_url""#)
                .body_contains("data:image/jpeg;base64,b64img");
            then.status(200).json_body(serde_json::json!({
                "choices": [{ "message": { "content": "texto extraido" } }]
            }));
        });

        let client = test_client();
        let result = call_openai_vision(
            &client,
            "openai",
            "key",
            "gpt-4o",
            "prompt",
            "image/jpeg",
            "b64img",
            Some(&server.url("/v1/chat/completions")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    #[tokio::test]
    async fn call_anthropic_vision_monta_payload_imagem() {
        LAST_INVOKE_MS.store(0, Ordering::SeqCst);
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .body_contains(r#""type":"image""#)
                .body_contains(r#""type":"base64""#)
                .body_contains(r#""media_type":"image/webp""#);
            then.status(200).json_body(serde_json::json!({
                "content": [{ "text": "texto extraido" }]
            }));
        });

        let client = test_client();
        let result = call_anthropic_vision(
            &client,
            "key",
            "claude",
            "prompt",
            "image/webp",
            "b64",
            Some(&server.url("/v1/messages")),
        )
        .await;
        assert!(result.is_ok());
        mock.assert();
    }

    // ── Validação de URL do Ollama (SSRF guard) e modelo Gemini ────────────

    #[test]
    fn resolve_ollama_url_aceita_padrao_e_loopback() {
        assert_eq!(
            resolve_ollama_base_url(None).unwrap(),
            "http://localhost:11434"
        );
        assert_eq!(
            resolve_ollama_base_url(Some("http://127.0.0.1:11435/")).unwrap(),
            "http://127.0.0.1:11435"
        );
        assert_eq!(
            resolve_ollama_base_url(Some("http://[::1]:11434")).unwrap(),
            "http://[::1]:11434"
        );
    }

    #[test]
    fn resolve_ollama_url_rejeita_hosts_remotos_e_credenciais() {
        assert!(resolve_ollama_base_url(Some("http://169.254.169.254/latest")).is_err());
        assert!(resolve_ollama_base_url(Some("https://evil.example.com")).is_err());
        assert!(resolve_ollama_base_url(Some("http://user:pass@localhost:11434")).is_err());
        assert!(resolve_ollama_base_url(Some("ftp://localhost:11434")).is_err());
    }

    #[test]
    fn validate_gemini_model_rejeita_injecao_de_path() {
        assert!(validate_gemini_model("gemini-2.5-flash").is_ok());
        assert!(validate_gemini_model("gemini-2.5-pro").is_ok());
        assert!(validate_gemini_model("../../evil?x=1").is_err());
        assert!(validate_gemini_model("gemini/hack").is_err());
        assert!(validate_gemini_model("gemini#frag").is_err());
        assert!(validate_gemini_model("").is_err());
    }

    // ── Descoberta dinâmica de modelos (list_models) ───────────────────────

    #[tokio::test]
    async fn fetch_openai_models_retorna_lista_e_detecta_401() {
        let server = MockServer::start();
        let mock_ok = server.mock(|when, then| {
            when.method(GET)
                .path("/v1/models")
                .header("authorization", "Bearer sk-valid");
            then.status(200).json_body(serde_json::json!({
                "data": [
                    { "id": "gpt-5.4", "created": 1750000000 },
                    { "id": "gpt-5.4-mini", "created": 1749000000 }
                ]
            }));
        });

        let client = test_client();
        let models = fetch_openai_like_models(
            &client,
            "openai",
            "sk-valid",
            Some(&server.url("/v1/models")),
        )
        .await
        .unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].id, "gpt-5.4");
        assert_eq!(models[0].created_at, Some(1_750_000_000));
        mock_ok.assert();

        let server_err = MockServer::start();
        server_err.mock(|when, then| {
            when.method(GET).path("/v1/models");
            then.status(401).body("invalid api key");
        });
        let err = fetch_openai_like_models(
            &client,
            "openai",
            "sk-bad",
            Some(&server_err.url("/v1/models")),
        )
        .await
        .unwrap_err();
        assert!(err.starts_with("AUTH_ERROR:"));
    }

    #[tokio::test]
    async fn fetch_anthropic_models_envia_headers_e_parseia_display_name() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET)
                .path("/v1/models")
                .header("x-api-key", "sk-ant-test")
                .header("anthropic-version", "2023-06-01");
            then.status(200).json_body(serde_json::json!({
                "data": [
                    {
                        "id": "claude-sonnet-4-6",
                        "display_name": "Claude Sonnet 4.6",
                        "created_at": "2026-02-19T00:00:00Z"
                    }
                ]
            }));
        });

        let client = test_client();
        let models =
            fetch_anthropic_models(&client, "sk-ant-test", Some(&server.url("/v1/models")))
                .await
                .unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "claude-sonnet-4-6");
        assert_eq!(models[0].name, "Claude Sonnet 4.6");
        assert!(models[0].created_at.is_some());
        mock.assert();
    }

    #[tokio::test]
    async fn fetch_gemini_models_filtra_generate_content_e_remove_prefixo() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET)
                .path("/v1beta/models")
                .header("x-goog-api-key", "AIza-test");
            then.status(200).json_body(serde_json::json!({
                "models": [
                    {
                        "name": "models/gemini-2.5-flash",
                        "displayName": "Gemini 2.5 Flash",
                        "inputTokenLimit": 1048576,
                        "supportedGenerationMethods": ["generateContent", "countTokens"]
                    },
                    {
                        "name": "models/text-embedding-004",
                        "displayName": "Embedding 004",
                        "supportedGenerationMethods": ["embedContent"]
                    }
                ]
            }));
        });

        let client = test_client();
        let models = fetch_gemini_models(&client, "AIza-test", Some(&server.url("/v1beta/models")))
            .await
            .unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "gemini-2.5-flash");
        assert_eq!(models[0].name, "Gemini 2.5 Flash");
        assert_eq!(models[0].context_window, Some(1_048_576));
        mock.assert();
    }

    #[tokio::test]
    async fn fetch_groq_models_ignora_inativos_e_captura_contexto() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET)
                .path("/openai/v1/models")
                .header("authorization", "Bearer gsk_test");
            then.status(200).json_body(serde_json::json!({
                "data": [
                    { "id": "llama-3.3-70b-versatile", "active": true, "context_window": 131072 },
                    { "id": "legacy-disabled", "active": false, "context_window": 8192 }
                ]
            }));
        });

        let client = test_client();
        let models = fetch_openai_like_models(
            &client,
            "groq",
            "gsk_test",
            Some(&server.url("/openai/v1/models")),
        )
        .await
        .unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "llama-3.3-70b-versatile");
        assert_eq!(models[0].context_window, Some(131_072));
        mock.assert();
    }

    #[tokio::test]
    async fn fetch_openrouter_models_parseia_visao_preco_e_gratuito() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET).path("/api/v1/models");
            then.status(200).json_body(serde_json::json!({
                "data": [
                    {
                        "id": "anthropic/claude-sonnet-4.6",
                        "name": "Anthropic: Claude Sonnet 4.6",
                        "context_length": 200000,
                        "architecture": { "input_modalities": ["text", "image"] },
                        "pricing": { "prompt": "0.000003", "completion": "0.000015" }
                    },
                    {
                        "id": "meta-llama/llama-3.3-70b:free",
                        "name": "Llama 3.3 Free",
                        "context_length": 131072,
                        "architecture": { "input_modalities": ["text"] },
                        "pricing": { "prompt": "0", "completion": "0" }
                    }
                ]
            }));
        });

        let client = test_client();
        let models = fetch_openrouter_models(&client, "", Some(&server.url("/api/v1/models")))
            .await
            .unwrap();
        assert_eq!(models.len(), 2);
        assert_eq!(models[0].supports_vision, Some(true));
        assert_eq!(models[0].is_free, Some(false));
        let pricing = models[0].pricing.as_ref().unwrap();
        assert!((pricing.input_per1_m.unwrap() - 3.0).abs() < 1e-6);
        assert!((pricing.output_per1_m.unwrap() - 15.0).abs() < 1e-6);

        assert_eq!(models[1].supports_vision, Some(false));
        assert_eq!(models[1].is_free, Some(true));
        mock.assert();
    }

    #[tokio::test]
    async fn fetch_ollama_models_lista_tags_locais() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(GET).path("/api/tags");
            then.status(200).json_body(serde_json::json!({
                "models": [
                    {
                        "name": "llama3.2:latest",
                        "size": 2147483648_u64,
                        "details": { "parameter_size": "3B" }
                    }
                ]
            }));
        });

        let client = test_client();
        let models = fetch_ollama_models(&client, Some(&server.url("/api/tags")))
            .await
            .unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].id, "llama3.2:latest");
        assert_eq!(models[0].name, "llama3.2:latest (3B)");
        assert_eq!(models[0].size_bytes, Some(2_147_483_648));
        mock.assert();
    }

    // ── Formatação de erro HTTP e mini teste de conexão ────────────────────

    #[test]
    fn format_http_error_traduz_429_cota_zero_e_rate_limit() {
        let zero_quota = format_http_error(
            429,
            "Gemini",
            r#"{"error":{"code":429,"message":"Quota exceeded for metric ... limit: 0"}}"#,
        );
        assert!(zero_quota.contains("Erro 429 do Gemini"));
        assert!(zero_quota.contains("cota gratuita"));

        let generic_429 = format_http_error(429, "Gemini", "RESOURCE_EXHAUSTED");
        assert!(generic_429.contains("Erro 429 do Gemini"));
        assert!(generic_429.contains("1 minuto"));

        let auth = format_http_error(401, "OpenAI", "invalid_api_key");
        assert!(auth.contains("Erro 401 do OpenAI"));
        assert!(auth.contains("chave de API inválida"));

        let not_found = format_http_error(404, "Anthropic", "not_found_error");
        assert!(not_found.contains("Erro 404 do Anthropic"));
        assert!(not_found.contains("modelo não encontrado"));
    }

    #[tokio::test]
    async fn run_connection_test_gemini_sucesso_e_erro_429() {
        let server = MockServer::start();
        let mock = server.mock(|when, then| {
            when.method(POST)
                .path("/gemini-2.5-flash:generateContent")
                .header("x-goog-api-key", "AIza-valid");
            then.status(200).json_body(serde_json::json!({
                "candidates": [{ "content": { "parts": [{ "text": "OK" }] } }]
            }));
        });

        let client = test_client();
        let res = run_connection_test(
            &client,
            "online",
            "gemini",
            "AIza-valid",
            "gemini-2.5-flash",
            None,
            Some(&server.url("")),
        )
        .await
        .unwrap();
        assert!(res.ok);
        assert_eq!(res.model, "gemini-2.5-flash");
        mock.assert();

        let server_429 = MockServer::start();
        server_429.mock(|when, then| {
            when.method(POST).path("/gemini-3.1-pro:generateContent");
            then.status(429)
                .body(r#"{"error":{"message":"Quota exceeded, limit: 0"}}"#);
        });
        let err = run_connection_test(
            &client,
            "online",
            "gemini",
            "AIza-free",
            "gemini-3.1-pro",
            None,
            Some(&server_429.url("")),
        )
        .await
        .unwrap_err();
        assert!(err.contains("Erro 429 do Gemini"));
        assert!(err.contains("cota gratuita"));
    }

    #[test]
    fn extract_gemini_text_ignora_partes_de_pensamento() {
        let json = serde_json::json!({
            "candidates": [{
                "content": {
                    "parts": [
                        { "text": "raciocínio interno", "thought": true },
                        { "text": "Resposta final adaptada!" }
                    ]
                }
            }]
        });
        assert_eq!(
            extract_gemini_text(&json).as_deref(),
            Some("Resposta final adaptada!")
        );
    }

    #[tokio::test]
    async fn run_connection_test_rejeita_api_key_vazia_no_modo_online() {
        let client = test_client();
        let err = run_connection_test(&client, "online", "openai", "", "gpt-5.4", None, None)
            .await
            .unwrap_err();
        assert!(err.contains("API key"));
    }
}
