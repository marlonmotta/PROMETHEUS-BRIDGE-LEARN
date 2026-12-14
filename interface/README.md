<p align="center">
  <img src="public/app-icon.png" alt="PBL Logo" width="120" />
</p>

<h1 align="center">PBL - PROMETHEUS · BRIDGE · LEARN (Desktop)</h1>

<p align="center">
  <strong>Interface desktop nativa (Tauri 2 + React 19) para adaptação de conteúdo pedagógico com IA</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-2.x-blue?logo=tauri" alt="Tauri" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4.x-06B6D4?logo=tailwindcss" alt="Tailwind" />
  <img src="https://img.shields.io/badge/Rust-Backend-000000?logo=rust" alt="Rust" />
</p>

---

## Sobre

Workspace desktop do **PROMETHEUS · BRIDGE · LEARN (PBL)**. Consome os componentes de UI, estado, prompts e i18n de `packages/shared` e os conecta ao backend nativo em Rust (Tauri 2).

### Modos de IA

| Modo        | Descrição                                   | Requisito                        |
| ----------- | ------------------------------------------- | -------------------------------- |
| **Manual**  | Monta o pedido pronto para colar em chats   | Nenhum                           |
| **Online**  | OpenAI, Anthropic, Groq, Gemini, OpenRouter | API Key (salva no keychain SO)   |
| **Offline** | Ollama rodando localmente (URL configurável)| [ollama.com](https://ollama.com) |

---

## Stack

| Camada      | Tecnologia                                         |
| ----------- | -------------------------------------------------- |
| Frontend    | React 19 + TypeScript + Tailwind CSS v4            |
| Build Tool  | Vite 7                                             |
| Backend     | Rust (Tauri 2)                                     |
| Markdown    | marked + DOMPurify                                 |
| Export      | DOCX (`docx-rs`), PDF (`genpdf`), HTML, MD, TXT    |
| Import      | PDF (`pdf-extract`), DOCX, ODT, TXT, MD, OCR Vision|
| Auto-update | `tauri-plugin-updater` (GitHub Releases)           |
| Testes      | Vitest + Testing Library + `cargo test`            |

---

## Instalação e Execução

As dependências são gerenciadas via **npm workspaces** na raiz do repositório:

```bash
# Na raiz do repositório
npm install

# Rodar app desktop em desenvolvimento (Vite na porta 1420 + Rust/Tauri)
npm run tauri -w interface -- dev

# Build de produção (instaladores .exe / .msi / .dmg / .AppImage)
npm run tauri -w interface -- build
```

---

## Scripts do Workspace

| Comando                         | Descrição                            |
| ------------------------------- | ------------------------------------ |
| `npm run dev -w interface`      | Inicia Vite dev server (porta 1420)  |
| `npm run build -w interface`    | Sincroniza versão + build frontend   |
| `npm run tauri -w interface -- dev` | Dev completo (Vite + Rust + janela) |
| `npm run tauri -w interface -- build` | Gera instaladores nativos      |
| `npm run test -w interface`     | Executa testes Vitest                |
| `npm run lint -w interface`     | Verifica erros ESLint                |

---

## Versionamento

A versão em `interface/package.json` é sincronizada automaticamente com `src-tauri/tauri.conf.json` e `src-tauri/Cargo.toml` via `scripts/sync-version.mjs` no `prebuild`, e injetada na UI via `define.__APP_VERSION__`.

---

## Comandos Tauri (Backend Rust)

| Comando                  | Módulo            | Descrição                                      |
| ------------------------ | ----------------- | ---------------------------------------------- |
| `load_personas`          | `personas.rs`     | Carrega 221 personas embutidas + locais        |
| `update_personas_online` | `personas.rs`     | Atualiza catálogo a partir do GitHub           |
| `delete_persona`         | `personas.rs`     | Remove persona local                           |
| `add_persona_from_file`  | `personas.rs`     | Importa persona `.json` por caminho            |
| `add_persona_from_json`  | `personas.rs`     | Importa persona `.json` por conteúdo           |
| `cache_avatar`           | `personas.rs`     | Cacheia avatar do repositório oficial          |
| `invoke_ai`              | `ai.rs`           | Executa adaptação via Ollama ou provedor cloud |
| `check_ollama`           | `ai.rs`           | Verifica disponibilidade do servidor Ollama    |
| `extract_image_text`     | `ai.rs`           | OCR de imagens via modelo Vision               |
| `import_file`            | `import.rs`       | Extrai texto de PDF, DOCX, ODT, TXT ou MD      |
| `export_file`            | `export.rs`       | Exporta DOCX, PDF, HTML, MD ou TXT             |
| `export_app_logs`        | `export.rs`       | Extrai logs da aplicação com redação de chaves |
| `save_api_key`           | `secure_store.rs` | Salva chave no keychain nativo do SO           |
| `get_api_key`            | `secure_store.rs` | Lê chave do keychain nativo (com migração)     |
| `delete_api_key`         | `secure_store.rs` | Remove chave do keychain e do store legado     |
