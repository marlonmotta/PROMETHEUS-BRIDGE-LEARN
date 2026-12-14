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

use serde_json::Value;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::LazyLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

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

// ─── Endpoints dos provedores (P4: centralizados como constantes) ────────────

const OLLAMA_CHAT_URL: &str = "http://localhost:11434/api/chat";
const OLLAMA_HEALTH_URL: &str = "http://localhost:11434";
const GEMINI_BASE_URL: &str = "https://generativelanguage.googleapis.com/v1beta/models";
const ANTHROPIC_URL: &str = "https://api.anthropic.com/v1/messages";
const OPENAI_URL: &str = "https://api.openai.com/v1/chat/completions";
const OPENROUTER_URL: &str = "https://openrouter.ai/api/v1/chat/completions";
const GROQ_URL: &str = "https://api.groq.com/openai/v1/chat/completions";

// ─── Helper genérico: send + parse + extract (P3: elimina duplicação) ────────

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
        return Err(format!("Erro {} do {}", status.as_u16(), provider_name));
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
    send_and_parse(
        client
            .post(&url)
            .header("x-goog-api-key", api_key)
            .json(&body),
        "/candidates/0/content/parts/0/text",
        "Gemini",
    )
    .await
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
}
