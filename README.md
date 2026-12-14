<div align="center">

# 🔱 PROMETHEUS · BRIDGE · LEARN

### Sistema Educacional Adaptativo com IA

> **A IA veste a máscara do universo que o aluno ama — e reescreve a educação pelo canal dele.**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![PT-BR](https://img.shields.io/badge/idioma-PT--BR-green.svg)](#)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-blue.svg)](https://v2.tauri.app)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg)](https://react.dev)
[![Rust](https://img.shields.io/badge/Rust-orange.svg)](https://www.rust-lang.org)

</div>

---

## 📑 Índice

- [Visão Geral](#-visão-geral)
- [Como Funciona](#-como-funciona)
- [Caso Real Validado](#-caso-real-validado)
- [Exemplo Prático: Jiraiya Sensei](#-exemplo-prático-jiraiya-sensei)
- [Arquitetura e Estrutura de Pastas](#-arquitetura-e-estrutura-de-pastas)
- [Pré-requisitos e Tecnologias](#-pré-requisitos-e-tecnologias)
- [Guia de Instalação e Execução](#-guia-de-instalação-e-execução)
- [Personas](#-personas)
- [Como Contribuir](#-como-contribuir)
- [Roadmap](#-roadmap)
- [Licença](#-licença)
- [Sobre](#-sobre)

---

## 🧠 Visão Geral

O **PROMETHEUS · BRIDGE · LEARN (PBL)** é um sistema educacional adaptativo que usa inteligência artificial para transformar a forma como cada aluno aprende. O professor sobe uma prova ou conteúdo, a IA reescreve no universo de hiperfoco do aluno (Naruto, Batman, Minecraft, futebol...) e o aluno recebe o **mesmo conteúdo pedagógico** — mas pelo canal que ele naturalmente compreende.

**Não é gamificação superficial — é adaptação cognitiva real mediada por IA.**

O sistema funciona em **3 camadas**:

| Camada                | O que faz                                                                              |
| --------------------- | -------------------------------------------------------------------------------------- |
| 🧩 **Personas**       | Arquivos JSON que fazem a IA "vestir a máscara" de um personagem que o aluno ama       |
| 🖥️ **Interface**      | Aplicação desktop nativa para professores gerenciarem personas, conteúdo e exportações |
| 🔗 **Ponte (Bridge)** | Conexão professor → IA → aluno, adaptando conteúdo ao universo de cada um              |

### 🧩 Para TODOS os alunos

O PBL não foi criado apenas para alunos neurodivergentes — foi criado para **todos**.

- 🧠 **Neurodivergentes** (TDAH, autismo, hiperfoco, deficiência intelectual) — alunos que aprendem por caminhos diferentes e precisam de um canal que respeite o modo como seus cérebros funcionam
- 🦸 **Alunos "padrão"** que simplesmente gostam de Batman, Minecraft, futebol ou K-pop — e aprendem melhor quando o conteúdo fala a língua deles
- 🎯 **Sem estigma** — a mesma ferramenta serve todos. 30 alunos, 30 personas diferentes, mesmo conteúdo pedagógico. Ninguém é "diferente" — todos recebem o conteúdo pelo canal que funciona

> 💡 A IA não substitui o professor. Ela **traduz** o conteúdo para o universo que o aluno já entende — e o professor continua sendo o coração do processo.

---

## ⚙️ Como Funciona

### Fluxo na Interface

```
 ❶ Professor abre o PBL
    │
 ❷ Seleciona uma persona (ex: Jiraiya Sensei)
    │
 ❸ Cola o conteúdo original da prova/aula
    │
 ❹ Escolhe disciplina + nível de dificuldade
     │
 ❺ Escolhe formato de saída (prova, resumo, exercícios, plano de aula)
     │
 ❻ Clica em "Gerar" → IA adapta o conteúdo
     │
 ❼ Resultado aparece na tela
     │
 ❽ Professor exporta como DOCX, TXT, MD ou HTML
```

### Fluxo de dados (por baixo dos panos)

```
┌────────────┐     ┌───────────────┐     ┌────────────────┐
│  Frontend  │     │  Backend Rust │     │   Provedor IA  │
│  React/TS  │────►│    (Tauri)    │────►│ Ollama/OpenAI/ │
│            │◄────│              │◄────│ Gemini/Claude  │
└────────────┘     └───────────────┘     └────────────────┘
      │                    │
      ▼                    ▼
  localStorage        Secure Store
  (settings)          (API keys)
```

1. O **frontend** monta o prompt usando `promptBuilder.ts` (persona + conteúdo + disciplina + dificuldade + formato + idioma)
2. Chama o **backend Rust** via `invoke("invoke_ai")` do Tauri
3. O backend faz a requisição HTTP ao provedor de IA escolhido
4. A resposta volta pelo mesmo caminho e é renderizada como Markdown na tela

---

## 📊 Caso Real Validado

<div align="center">

|                 |             Antes             |             Depois              |
| --------------- | :---------------------------: | :-----------------------------: |
| **Aluno**       | 18 anos, DI, idade mental ~11 | Hiperfoco: **Naruto / Jiraiya** |
| **Notas**       |           **0 a 3**           |            **8 a 9**            |
| **Engajamento** |             Zero              |        Real e mensurável        |

</div>

> A IA assumiu a identidade do **Jiraiya Sensei** e reescreveu provas inteiras no universo ninja.
> O aluno respondeu porque **finalmente entendeu** — pelo canal dele.

---

## 🐸 Exemplo Prático: Jiraiya Sensei

<table>
<tr>
<td width="50%">

### ❌ Prova Original

> _"Calcule 3/4 + 1/2. Para somar frações com denominadores diferentes, primeiro encontre o MMC dos denominadores."_

</td>
<td width="50%">

### ✅ Prova com Persona Jiraiya

> 🐸 **MISSÃO RANK C — Jutsu de Combinação de Chakra!**
>
> E aí moleque! Imagina que você tem 3/4 do seu chakra num braço e 1/2 no outro. Pra soltar um Rasengan completo, os chakras precisam estar no mesmo fluxo!
>
> **Passo 1** — Selo de Harmonização (MMC): o menor número que 4 e 2 dividem? **4**!
>
> **Passo 2** — 3/4 tá certo. Mas 1/2 = **2/4**!
>
> **Passo 3** — 3/4 + 2/4 = **5/4** 💥
>
> _Yosh! Jutsu completo!_

</td>
</tr>
</table>

**O aluno aprendeu frações. A IA só mudou o canal.**

---

## 🧩 Anatomia de uma Persona (template.json)

Cada persona é um arquivo JSON com **8 blocos principais** que definem completamente como a IA se comporta:

| Bloco | O que define |
|-------|-------------|
| `meta` | Identificação — id, versão, autor, tags, categoria, classificação etária |
| `character` | Quem é — universo, papel, personalidade, relação com o aluno |
| `voice` | Como fala — tom, vocabulário, bordões, palavras proibidas |
| `pedagogy` | Como ensina — estratégia, níveis de dificuldade, tratamento de erros/acertos |
| `cognitive_bridge` | 🔥 **O diferencial do PBL** — mapeamento explícito: conteúdo escolar → universo do aluno |
| `prompts` | System prompt + instrução de reescrita prontos pra qualquer LLM |
| `examples` | Antes/depois de reescrita (prova original → prova adaptada) |
| `validation` | LLMs testadas, limitações, melhorias sugeridas |

> O `cognitive_bridge` é o coração do PBL — é ele que transforma "calcule 3/4 + 1/2" em "combine o chakra dos dois braços pra soltar o Rasengan". Sem ele, seria só cosplay de IA.

---

## 📁 Arquitetura e Estrutura de Pastas

### Monorepo — Visão Geral

O projeto é um **monorepo npm** com 3 pacotes principais:

```
PROMETHEUS-BRIDGE-LEARN/
│
├── packages/shared/          ← KERNEL — lógica de negócio compartilhada
│   └── src/
│       ├── constants.ts          ← Único source of truth: enums, defaults, tipos
│       ├── promptBuilder.ts      ← Motor de montagem de prompt (função pura)
│       ├── appReducer.ts         ← Estado global (Flux sem biblioteca externa)
│       ├── storage.ts            ← Abstração de persistência (IStorage interface)
│       └── components/           ← UI compartilhada entre web e desktop
│
├── web/                      ← PLATAFORMA WEB (React + Vite, deploy Vercel)
│   └── src/
│       ├── pages/WebApp.tsx       ← Orchestrator web (useReducer + WebAdapter)
│       └── lib/services/
│           ├── web-adapter.ts        ← IAppService web (fetch + localStorage + Blob)
│           └── types.ts              ← Interface IAppService (contrato das plataformas)
│
├── interface/                ← PLATAFORMA DESKTOP (Tauri 2 + React)
│   ├── src/App.tsx             ← Orchestrator desktop (useReducer + Tauri invoke)
│   └── src-tauri/src/
│       ├── lib.rs                ← Entry point Rust: registra commands, 221 personas embutidas
│       ├── ai.rs                 ← Bridge para 6 provedores de IA + OCR Vision
│       ├── export.rs             ← Exportação multi-formato (PDF, DOCX, HTML, MD, TXT) + logs
│       ├── import.rs             ← Importação de arquivos (PDF, DOCX, ODT, TXT, MD)
│       ├── personas.rs           ← CRUD de personas + sanitização anti-traversal + cache avatar
│       └── secure_store.rs       ← Armazenamento de API keys no keychain nativo do SO
│
├── personas/                 ← Catálogo de 221 personas (199 fictícias + 22 reais)
├── workers/log-reporter/     ← Cloudflare Worker opcional para auto-report anônimo de erros
└── .github/workflows/        ← CI (lint, typecheck, testes + coverage, Rust) + Release
```

### Fluxo de Dados

```
packages/shared  ──►  web/        (WebAdapter + WebApp.tsx)  ──►  Vercel CDN
                 └─►  interface/  (App.tsx + Rust/Tauri 2)   ──►  Binário nativo
```

O `packages/shared` tem **zero dependência** de `web/` ou `interface/`.
Quando as duas plataformas precisam de uma feature nova, a lógica vai em `packages/shared/`,
e cada plataforma provê sua implementação de infraestrutura (`WebAdapter` vs comandos Rust).

### Módulos-chave do Backend Rust

| Módulo            | Responsabilidade                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `personas.rs`     | Carrega personas (embutidas + locais), atualização online via GitHub, importação, exclusão, sanitização e cache de avatares  |
| `ai.rs`           | Bridge unificado para 6 provedores (Ollama, OpenAI, Anthropic, Gemini, OpenRouter, Groq), rate limiting e OCR via Vision     |
| `export.rs`       | Exportação multi-formato (DOCX, PDF, HTML, MD, TXT), validação de path contra diretórios de sistema e exportação de logs     |
| `import.rs`       | Extração de texto de PDF, DOCX, ODT, TXT e MD com limites de tamanho e proteção contra ZIP bomb                              |
| `secure_store.rs` | Persistência segura de API keys no keychain nativo do SO (`keyring`), com fallback para `tauri-plugin-store`                 |

### Módulos-chave do Frontend (`packages/shared`)

| Módulo             | Responsabilidade                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `promptBuilder.ts` | Função pura que monta o prompt (persona + conteúdo + disciplina + dificuldade + formato + idioma)                      |
| `constants.ts`     | Source of truth para disciplinas, modelos, temas (`dark`/`light`/`system`), configurações e tipos TypeScript           |
| `appReducer.ts`    | Estado global via `useReducer` + persistência granular em `IStorage`                                                   |
| `examTemplate.ts`  | Template A4 para impressão de provas e remoção/reaplicação segura de cabeçalhos                                        |
| `i18n/`            | Internacionalização em 4 idiomas (`pt-BR`, `en`, `es`, `fr`)                                                           |

---

## 🛠️ Pré-requisitos e Tecnologias

### Tecnologias do Projeto

| Camada       | Tecnologia                                  | Versão  |
| ------------ | ------------------------------------------- | ------- |
| **Frontend** | React + TypeScript                          | 19.x / 5.x |
| **Styling**  | Tailwind CSS                                | 4.x     |
| **Build**    | Vite                                        | 7.x     |
| **Testes**   | Vitest + React Testing Library + Cargo test | 4.x     |
| **Desktop**  | Tauri                                       | 2.x     |
| **Backend**  | Rust                                        | 1.80+   |
| **IA Local** | Ollama (opcional, desktop)                  | —       |
| **IA Cloud** | OpenAI, Anthropic, Gemini, Groq, OpenRouter | —       |

### Pré-requisitos na Máquina

| Ferramenta    | Versão mínima | Comando de verificação |
| ------------- | ------------- | ---------------------- |
| **Node.js**   | 20.x (ou 18+) | `node --version`       |
| **npm**       | 9.x           | `npm --version`        |
| **Rust**      | 1.80+         | `rustc --version`      |

> **Windows:** Instale o [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) com a carga de trabalho "Desenvolvimento desktop com C++".
>
> **Ollama (opcional):** Necessário apenas para o modo offline no app desktop. [Baixe aqui](https://ollama.com).

---

## 🚀 Guia de Instalação e Execução

### 1. Clone o repositório

```bash
git clone https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN.git
cd PROMETHEUS-BRIDGE-LEARN
```

### 2. Instale as dependências (na raiz do monorepo)

```bash
npm install
```

### 3. Rode em modo de desenvolvimento

```bash
# Versão Web (Vite na porta 5173)
npm run dev

# Versão Desktop (Tauri + Vite na porta 1420)
npm run tauri -w interface -- dev
```

> Na primeira execução do desktop, o Cargo baixa e compila as dependências Rust (~2 minutos).
> Após isso, o hot-reload do frontend é instantâneo.

### 4. Configure a IA (pela interface)

1. Abra **Configurações → Inteligência Artificial**
2. Escolha o **modo de IA**:
   - **Manual (grátis):** monta o pedido pronto para copiar e colar no ChatGPT, Gemini ou Claude
   - **Online (Nuvem):** conecta diretamente via sua chave de API (OpenAI, Anthropic, Gemini, Groq ou OpenRouter)
   - **Local (Offline, desktop):** usa Ollama rodando na sua máquina (URL configurável)
3. Opcionalmente, ajuste **Tema (Escuro / Claro / Sistema)** e **Idioma (PT-BR, EN, ES, FR)** na aba **Geral**

### 5. Rode os testes, lint e typecheck

```bash
# Typecheck + Lint (todos os workspaces)
npm run typecheck:shared && npm run typecheck
npm run lint:shared && npm run lint

# Testes do frontend (web + interface)
npm test

# Testes e checks do backend Rust
cargo fmt --manifest-path interface/src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path interface/src-tauri/Cargo.toml -- -D warnings
cargo test --manifest-path interface/src-tauri/Cargo.toml
```

### 6. Build de produção

```bash
# Web (saída em web/dist/)
npm run build

# Desktop Tauri (instaladores em interface/src-tauri/target/release/bundle/)
npm run tauri -w interface -- build
```

---

## 🧩 Personas

O PBL inclui **221 personas embutidas** (199 fictícias e 22 personalidades reais), cobrindo animes, games, quadrinhos, cinema, literatura, ciências e história.

Consulte o catálogo completo em [docs/PERSONAS-CATALOGO.md](docs/PERSONAS-CATALOGO.md), o backlog em [docs/PERSONAS-BACKLOG.md](docs/PERSONAS-BACKLOG.md) e o template em `personas/templates/template.json`.

---

## 🤝 Como Contribuir

Contribuições são muito bem-vindas! O PBL é um projeto que depende da comunidade para crescer — especialmente na criação de novas personas.

### Passos rápidos:

1. Faça um **fork** do repositório
2. Crie uma **branch** descritiva (`feat/nova-persona-hermione`)
3. Faça suas alterações seguindo o [guia de contribuição](CONTRIBUTING.md)
4. Use **Conventional Commits** (`feat:`, `fix:`, `docs:`)
5. Abra um **Pull Request** com descrição clara

Consulte o [CONTRIBUTING.md](CONTRIBUTING.md) para instruções detalhadas.

---

## 🔥 O Nome

<div align="center">

### 🔥 P.R.O.M.E.T.H.E.U.S

*"Um sistema adaptável que reescreve a educação, centrado no humano, para todo aluno entender de verdade"*

| | | | | | | | | | |
|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| **P** | **R** | **O** | **M** | **E** | **T** | **H** | **E** | **U** | **S** |
| Protean | Rewriting | Output | Mind | Education | Teaching | Human | Every | Understanding | System |
| *Adaptável* | *Reescrevendo* | *Focado em* | *Centrado na* | *Educação* | *Ensino* | *Humano* | *Todo* | *Compreensão* | *Sistema* |
| *multiforme* | *as regras* | *resultado* | *mente* | *como base* | *transformado* | *primeiro* | *aluno* | *profunda* | *completo* |

---

### 🌉 B.R.I.D.G.E

*"Building Real, Intelligent, and Dynamic connections for Growth through Experiences"*

*Construindo conexões reais, inteligentes e dinâmicas para o crescimento através de experiências.*

| | | | | | |
|:---:|:---:|:---:|:---:|:---:|:---:|
| **B** | **R** | **I** | **D** | **G** | **E** |
| Building | Real | Intelligent | Dynamic | Growth | Experiences |
| *Construindo* | *Conexões reais* | *Inteligentes* | *Dinâmicas* | *Crescimento* | *Experiências* |

---

### 📖 L.E.A.R.N

*"Leveraging Every Adaptive and Responsive pathway, Naturally"*

*Alavancando cada caminho adaptativo e responsivo de aprendizado, naturalmente.*

| | | | | |
|:---:|:---:|:---:|:---:|:---:|
| **L** | **E** | **A** | **R** | **N** |
| Leveraging | Each | Adaptive | Route | Naturally |
| *Alavancando* | *Cada* | *Caminho adaptativo* | *De aprendizado* | *Naturalmente* |

</div>

---

## 🗺️ Roadmap

| Fase              | Status       | Descrição                                                                      |
| ----------------- | ------------ | ------------------------------------------------------------------------------ |
| **1. Fundação**   | ✅ Concluída | Nome, estrutura, conceito, decisões arquiteturais                              |
| **2. Core**       | ✅ Concluída | Schema de personas + Jiraiya Sensei (caso validado)                            |
| **3. Interface**  | ✅ Concluída | App Tauri com React, 6 provedores de IA, exportação multi-formato              |
| **4. Qualidade**  | ✅ Concluída | Testes automatizados, segurança (CSP, XSS, path traversal), modularização Rust |
| **5. Expansão**   | ✅ Concluída | +220 personas, plataforma Web, CI/CD com GitHub Actions, tema claro/escuro, i18n (4 idiomas) |
| **6. Comunidade** | 🔜 Próxima   | Perfis cognitivos, validação com psicólogos e guia pedagógico expandido                      |
| **7. Rede**       | 🔮 Futuro    | Integração professor ↔ aluno e código de turma                                               |

---

## ⚖️ Licença

MIT — Use, modifique, distribua. Só não esqueça de dar os créditos.

---

<div align="center">

## 💬 Sobre

### **Marlon Motta**

_Just a human trying to help other humans learn better._
<br>
_Apenas um humano tentando ajudar outros humanos a aprender melhor._

</div>

Quando eu era aluno, eu era daqueles que **não aprendia do jeito tradicional**. A matéria simplesmente não entrava — não porque eu não me esforçava, mas porque o formato não falava a minha língua. Eu sabia que o problema não era comigo. Mas ninguém me deu uma alternativa.

Aos 18, 19 anos, comecei a dar aulas. E encontrei os mesmos problemas do outro lado — alunos brilhantes que travavam diante de uma prova genérica. Eu via o potencial, mas não tinha ferramentas pra alcançar eles. Então comecei a rabiscar ideias, anotar métodos, imaginar um jeito de **traduzir o conteúdo pro universo de cada aluno**. Mas na época, eu não tinha capacidade técnica pra construir o que imaginava. Guardei as anotações e segui em frente.

Anos depois, em 2023, uma professora me procurou com um caso que mudou tudo: um aluno de 18 anos com deficiência intelectual, idade mental por volta de 11 anos. Notas entre **0 e 3**. Zero engajamento. Juntos, criamos um método simples — usando webchat e IA generativa, fizemos a IA "vestir" personagens que o aluno amava. Jiraiya (Naruto), Batman, personagens que faziam sentido pro mundo dele. O resultado? Notas de **8 e 9**. Não porque a prova ficou mais fácil — porque finalmente **falou a língua dele**.

Aquelas anotações que eu guardei por anos tinham virado realidade.

Depois disso, amigos se juntaram ao projeto com a mesma visão. Hoje o PBL é um esforço coletivo — desenvolvedores, educadores e entusiastas trabalhando juntos pra tornar a educação mais humana, mais adaptativa e mais acessível. Estamos fazendo o melhor possível, um passo de cada vez.

Esse projeto existe porque **nenhum aluno deveria ser invisível**.

<div align="center">

> *"Se a escola não fala a língua do aluno, a tecnologia pode traduzir."*

> *Not a guru. Not a genius.*
> *Someone who learned the hard way —*
> *and wants to make it easier for you.*

> *Não sou guru. Não sou gênio.*
> *Sou alguém que aprendeu do jeito difícil —*
> *e quer tornar isso mais fácil pra você.*

---

**⭐ Se esse projeto faz sentido pra você, dá uma estrela!**
**Ajuda a alcançar mais professores e mais alunos.**

</div>


