/**
 * @module promptBuilder
 * @description Construtor de prompts para a adaptação de conteúdo pedagógico.
 *
 * Centraliza a lógica de montagem dos prompts enviados à IA, extraindo essa
 * responsabilidade do componente `App.tsx`. Isso segue o princípio de Separação
 * de Responsabilidades (SoC) e torna a lógica de negócio isolada e testável.
 *
 * ## Por que este módulo existe?
 *
 * A construção do prompt envolve regras de negócio complexas:
 * - Seleção de adaptações por disciplina (`subject_adaptations`)
 * - Ajuste de nível de dificuldade (`difficulty_levels`)
 * - Composição ordenada do prompt final com contexto pedagógico
 *
 * Manter essa lógica inline no componente React viola SoC e dificulta
 * a escrita de testes unitários.
 */

import {
  SUBJECTS,
  DIFFICULTIES,
  MODEL_PLACEHOLDERS,
  OUTPUT_LANGUAGES,
  type Persona,
  type Settings,
} from "./constants";

/**
 * Resultado da construção do prompt, contendo todos os elementos necessários
 * para chamar o backend de IA.
 */
export interface PromptPayload {
  /** Prompt de sistema que define a identidade da persona */
  systemPrompt: string;
  /** Instrução completa contendo a adaptação e o conteúdo original */
  rewriteInstruction: string;
  /** Provedor de IA selecionado (ex: "ollama", "openai") */
  provider: string;
  /** Modelo específico do provedor (ex: "gpt-5.4", "llama3") */
  model: string;
}

/**
 * Mapa de instruções de formato para o prompt da IA.
 *
 * Define como cada formato de saída deve ser estruturado. Esses
 * blocos são injetados no prompt apenas quando o formato não é "free".
 */
const FORMAT_INSTRUCTIONS: Record<string, string> = {
  exam: `FORMATO DE SAÍDA OBRIGATÓRIO - Formate o conteúdo adaptado como uma PROVA ESCOLAR seguindo esta estrutura:

[MATÉRIA EM MAIÚSCULO] - AVALIAÇÃO ADAPTADA

Nome: ______________________________
Professor(a): ______________________________ (deixar em branco para o professor preencher)
Turma: ____________  Data: ____/____/________
Nota: _____

[Introdução imersiva: 1 parágrafo curto de 2 a 3 linhas na voz da persona contextualizando a avaliação]

[Questões formatadas seguindo a MESMA ORDEM, QUANTIDADE e ESTRUTURA do conteúdo original fornecido, adaptando apenas a linguagem ao universo da persona]

REGRAS:
- Siga a ordem, quantidade e organização do conteúdo original (se tem seções, mantenha as seções; se tem numeração, mantenha)
- Adapte a linguagem ao universo da persona nos enunciados, mas o conteúdo acadêmico e os dados numéricos devem ser idênticos e precisos
- Numere todas as questões sequencialmente e mantenha o texto enxuto para caber na menor quantidade de páginas possível
- Para questões de múltipla escolha, use A) B) C) D)
- Para questões dissertativas, adicione apenas de 3 a 5 linhas em branco para a resposta (NÃO use centenas de underlines/traços)
- NÃO adicione aulas teóricas antes das questões, NÃO invente questões extras, desafios práticos adicionais, glossário ou simulado paralelo
- Inclua gabarito SOMENTE se o conteúdo original já contiver gabarito`,

  summary: `FORMATO DE SAÍDA OBRIGATÓRIO - Formate o conteúdo adaptado como um RESUMO DIDÁTICO seguindo EXATAMENTE esta estrutura:

[MATÉRIA EM MAIÚSCULO] - RESUMO ADAPTADO

Nome: ______________________________
Professor(a): ______________________________ (deixar em branco para o professor preencher)
Turma: ____________  Data: ____/____/________

---

[Introdução imersiva: 1-2 parágrafos na voz da persona]

---

CONCEITOS-CHAVE
[Lista dos conceitos principais extraídos do conteúdo, com definição curta e destaque em negrito]

DESENVOLVIMENTO
[Conteúdo fornecido reorganizado em seções numeradas com títulos em negrito, explicado na voz da persona]

1. [Título do Tópico]
   [Explicação adaptada]

2. [Título do Tópico]
   [Explicação adaptada]

GLOSSÁRIO
[Termos técnicos do conteúdo explicados pela persona, 1 linha cada]

IMPORTANTE: Se o conteúdo original contiver gabarito ou respostas, inclua-os ao final.`,

  exercises: `FORMATO DE SAÍDA OBRIGATÓRIO - Formate o conteúdo adaptado como uma LISTA DE EXERCÍCIOS seguindo EXATAMENTE esta estrutura:

[MATÉRIA EM MAIÚSCULO] - LISTA DE EXERCÍCIOS ADAPTADA

Nome: ______________________________
Professor(a): ______________________________ (deixar em branco para o professor preencher)
Turma: ____________  Data: ____/____/________

---

[Introdução imersiva: 1-2 parágrafos na voz da persona explicando o objetivo dos exercícios]

---

NÍVEL 1 - AQUECIMENTO
[Exercícios simples de aplicação direta, numerados, com espaço para resposta]

NÍVEL 2 - DESENVOLVIMENTO
[Exercícios intermediários que combinam conceitos, numerados]

NÍVEL 3 - DESAFIO
[Exercícios avançados e abertos, numerados]

Use o conteúdo fornecido como base para criar os exercícios. Adapte a linguagem ao universo da persona nos enunciados.
IMPORTANTE: Se o conteúdo original contiver gabarito, inclua-o ao final da lista adaptada.`,

  lesson_plan: `FORMATO DE SAÍDA OBRIGATÓRIO - Formate o conteúdo adaptado como um PLANO DE AULA seguindo EXATAMENTE esta estrutura:

[MATÉRIA EM MAIÚSCULO] - PLANO DE AULA ADAPTADO

Professor(a): ______________________________ (deixar em branco para o professor preencher)
Turma: ____________  Data: ____/____/________
Duração: ____________

---

1. OBJETIVOS DE APRENDIZAGEM
   [3-5 objetivos claros e mensuráveis baseados no conteúdo fornecido]

2. RECURSOS NECESSÁRIOS
   [Lista de materiais e preparações]

3. DESENVOLVIMENTO DA AULA

   Momento 1 - Abertura (__ min)
   [Atividade de engajamento na voz da persona]

   Momento 2 - Desenvolvimento (__ min)
   [Explicação do conteúdo com a abordagem da persona]

   Momento 3 - Prática (__ min)
   [Atividade prática para os alunos]

   Momento 4 - Encerramento (__ min)
   [Revisão e fechamento na voz da persona]

4. AVALIAÇÃO
   [Como verificar se os objetivos foram alcançados]

5. OBSERVAÇÕES PARA O PROFESSOR
   [Dicas de adaptação e possíveis dificuldades]`,
};

const SYSTEM_SCOPE_RULES = `REGRAS DE ESCOPO E ESTRUTURA (prioridade máxima):
- Atue com a voz, o tom e as analogias da persona, mas adapte ESTRITAMENTE o conteúdo fornecido pelo usuário.
- NÃO invente nem acrescente seções extras não solicitadas (como minidesafios, missões práticas adicionais, glossário, simulado paralelo, aula teórica antes das questões ou gabarito), salvo se o formato de saída escolhido exigir explicitamente.
- Mantenha a extensão proporcional ao material original, sem emojis, sem sintaxe LaTeX e sem crases em números ou unidades.`;

const WRITING_STYLE_RULES = `\nREGRAS OBRIGATÓRIAS DE ESCRITA, TAMANHO E FORMATAÇÃO (têm prioridade sobre qualquer instrução de estrutura da persona):
- EXTENSÃO PROPORCIONAL E CONCISÃO: mantenha o texto enxuto e proporcional ao tamanho do material original (uma atividade curta de 3 questões deve caber em 1 página, nunca virar várias páginas).
- SEM INVENTAR CONTEÚDO EXTRA: adapte ESTRITAMENTE o conteúdo fornecido. Quando o original for uma prova ou conjunto de questões, mantenha exatamente a mesma quantidade, ordem e alternativas. NÃO crie aulas teóricas antes de cada questão, NÃO adicione desafios/missões extras, NÃO crie glossário nem simulado paralelo e NÃO inclua gabarito se o original não tiver gabarito (salvo se o formato de saída escolhido exigir explicitamente).
- ABERTURA E FECHAMENTO BREVES: comece com um título principal em Markdown ("# Título da Atividade"), use no máximo 1 parágrafo curto (2 a 3 linhas) na abertura na voz da persona, destaque cada rótulo de questão em negrito ("**Questão 1.**") e feche com 1 frase curta no final.
- NÃO use emojis, símbolos decorativos ou emoticons em nenhuma parte do texto (nem em títulos, listas ou dicas).
- Use travessão (—) apenas quando realmente necessário (por exemplo, para abrir fala de diálogo). Prefira vírgulas, dois-pontos, parênteses ou ponto final para manter a leitura natural.
- Escreva fórmulas e contas em texto simples legível (ex.: Velocidade Média = Distância / Tempo, 200 × 15 ÷ 100), SEM usar sintaxe LaTeX (não use $$, $, \\frac, \\text).
- NÃO use crases (\`) em números, operações, unidades ou porcentagens (escreva 15%, km/h e 2.500 - 1.750 como texto normal).
- Revise ortografia, acentuação, concordância e consistência dos nomes/termos antes de finalizar, garantindo um texto limpo e pronto para impressão.`;

function isLegacyExtraSectionRule(ruleBody: string): boolean {
  const text = ruleBody.trim();
  if (/^N[AÃ]O\s+adicione/i.test(text)) return false;
  if (/\bsimulado\b/i.test(text)) return true;
  if (/\bgloss[aá]rio\b/i.test(text)) return true;
  if (/\bao final\b/i.test(text)) return true;
  return false;
}

/**
 * Remove cláusulas legadas de `prompts.system_prompt` que forçavam a IA a gerar
 * seções extras (minidesafio, glossário, simulado limpo), protegendo inclusive
 * personas importadas manualmente pelo usuário.
 */
export function sanitizePersonaSystemPrompt(raw: string): string {
  if (!raw || !/\b(simulado|gloss[aá]rio)\b/i.test(raw)) return raw;
  if (/N[AÃ]O\s+adicione\s+se[cç][oõ]es\s+extras/i.test(raw)) return raw;

  const firstRuleIdx = raw.search(/\(\d+\)\s+/);
  if (firstRuleIdx === -1) return raw;

  const prefix = raw.slice(0, firstRuleIdx);
  const parts = raw.slice(firstRuleIdx).split(/(?=\(\d+\)\s+)/).filter(Boolean);
  const kept: string[] = [];

  for (const part of parts) {
    const match = part.match(/^\(\d+\)\s+([\s\S]+)$/);
    if (!match) {
      kept.push(part);
      continue;
    }
    const body = match[1].trim();
    if (!isLegacyExtraSectionRule(body)) {
      kept.push(body);
    }
  }

  const renumbered = kept
    .map((body, idx) => `(${idx + 1}) ${body}`)
    .join(" ");

  return `${prefix}${renumbered}`.replace(/\s{2,}/g, " ").trim();
}

/**
 * Remove frases finais legadas de `prompts.rewrite_instruction` que pediam
 * desafio/missão extra, glossário temático e simulado limpo.
 */
export function sanitizePersonaRewriteInstruction(raw: string): string {
  if (!raw || !/\b(simulado|gloss[aá]rio)\b/i.test(raw)) return raw;
  if (/sem adicionar novas perguntas/i.test(raw)) return raw;

  return raw
    .replace(
      /\s*Ao final de cada se[cç][aã]o,[^.]*\.\s*Finalize com[^.]*simulado[^.]*\./gi,
      "",
    )
    .replace(/\s*Ao final,\s*inclua:\s*\(a\)[\s\S]*$/i, "")
    .replace(/\s*Ao final,\s*inclua[^.]*(?:gloss[aá]rio|simulado)[^.]*\./gi, "")
    .replace(/\s*Ao final:\s*[^.]*(?:gloss[aá]rio|simulado)[^.]*\./gi, "")
    .replace(/\s*Inclua\s+[^.]*(?:gloss[aá]rio|simulado)[^.]*\./gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Constrói o payload completo para invocação da IA.
 *
 * Combina a persona selecionada, o conteúdo do usuário e as configurações
 * de IA para gerar o prompt final. A ordem dos blocos no prompt é intencional:
 * instrução base → formato de saída → idioma → adaptação da disciplina →
 * nível de dificuldade → conteúdo original.
 *
 * @param persona - Persona selecionada com prompts e pedagogia
 * @param content - Conteúdo original do professor a ser adaptado
 * @param subject - Chave da disciplina (ex: "math", "history")
 * @param difficulty - Nível de dificuldade ("simple", "moderate", "advanced")
 * @param settings - Configurações globais de IA do usuário
 * @returns Payload pronto para ser enviado ao comando `invoke_ai` do Tauri
 */
export function buildPromptPayload(
  persona: Persona,
  content: string,
  subject: string,
  difficulty: string,
  settings: Settings,
): PromptPayload {
  // Busca a adaptação específica da disciplina configurada na persona
  const subjectAdaptation =
    persona.pedagogy?.subject_adaptations?.[subject] || "";

  // Normaliza aliases pedagógicos (fundamental/medio/avancado -> simple/moderate/advanced)
  const DIFFICULTY_ALIASES: Record<string, string> = {
    fundamental: "simple",
    medio: "moderate",
    avancado: "advanced",
  };
  const normalizedDifficulty = DIFFICULTY_ALIASES[difficulty] ?? difficulty;
  const difficultyKey =
    normalizedDifficulty in DIFFICULTIES ? normalizedDifficulty : "simple";
  const difficultyInstruction =
    persona.pedagogy?.difficulty_levels?.[difficultyKey] || "";

  // Label legível da disciplina para inserção no prompt
  const subjectLabel = SUBJECTS[subject] || subject;

  // Instrução de formato de saída (apenas quando não é "free"/livre)
  const formatKey = settings.outputFormat || "free";
  const formatInstruction = FORMAT_INSTRUCTIONS[formatKey] || "";

  // Instrução de idioma (apenas quando não é o padrão pt-BR)
  const langKey = settings.outputLanguage || "pt-BR";
  const langLabel = OUTPUT_LANGUAGES[langKey] || langKey;
  const langInstruction =
    langKey !== "pt-BR" ? `\nResponda inteiramente em ${langLabel}.` : "";

  // Sanitiza cláusulas legadas da persona (ex: personas externas importadas)
  const cleanSystemBase = sanitizePersonaSystemPrompt(
    persona.prompts?.system_prompt || "",
  );
  const cleanRewriteBase = sanitizePersonaRewriteInstruction(
    persona.prompts?.rewrite_instruction || "",
  );

  // Regras de escopo vão também no systemPrompt (maior autoridade na LLM)
  const systemPrompt = cleanSystemBase
    ? `${cleanSystemBase}\n\n${SYSTEM_SCOPE_RULES}`
    : SYSTEM_SCOPE_RULES;

  // Monta a instrução de reescrita com todos os blocos contextuais
  const rewriteInstruction = [
    cleanRewriteBase,
    formatInstruction ? `\nFORMATO DE SAÍDA: ${formatInstruction}` : "",
    langInstruction,
    subjectAdaptation
      ? `\nAdaptação para ${subjectLabel}: ${subjectAdaptation}`
      : "",
    difficultyInstruction ? `\nNível: ${difficultyInstruction}` : "",
    WRITING_STYLE_RULES,
    `\n\n<CONTEUDO_ORIGINAL>\n${content || "[Nenhum conteúdo fornecido]"}\n</CONTEUDO_ORIGINAL>`,
  ].join("");

  // Resolve o provedor e modelo com base no modo de IA configurado
  const provider = settings.mode === "offline" ? "ollama" : settings.provider;
  const model =
    settings.mode === "offline"
      ? settings.ollamaModel
      : settings.model || MODEL_PLACEHOLDERS[settings.provider] || "";

  return {
    systemPrompt,
    rewriteInstruction,
    provider,
    model,
  };
}
