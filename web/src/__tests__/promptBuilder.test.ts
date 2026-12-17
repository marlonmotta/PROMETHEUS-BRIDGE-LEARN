/**
 * Testes unitários do módulo promptBuilder.
 * Portado do desktop com os mesmos cenários de teste.
 */

import { describe, it, expect } from "vitest";
import {
  buildPromptPayload,
  sanitizePersonaRewriteInstruction,
  sanitizePersonaSystemPrompt,
} from "@pbl/shared/promptBuilder";
import type { Persona, Settings } from "@pbl/shared/constants";

const mockPersona: Persona = {
  meta: {
    id: "goku",
    display_name: "Goku",
    category: "fictional",
    target_age_range: "11-14",
    tags: [],
  },
  character: { universe: "Dragon Ball", role: "Guerreiro Saiyajin" },
  prompts: {
    system_prompt: "Você é o Goku, um guerreiro Saiyajin.",
    greeting: "Ei, eu sou o Goku!",
    rewrite_instruction:
      "Adapte o conteúdo usando referências do universo Dragon Ball.",
  },
  pedagogy: {
    subject_adaptations: {
      math: "Use batalhas e power levels como exemplos numéricos",
      science: "Relate a conceitos de Ki e energia",
    },
    difficulty_levels: {
      simple: "Explique como se fosse para o Gohan criança",
      moderate: "Nível de treinamento na sala do tempo",
      advanced: "Complexidade de estratégia contra Jiren",
    },
  },
};

const defaultSettings: Settings = {
  mode: "manual",
  provider: "openai",
  model: "",
  ollamaModel: "llama3",
  ollamaUrl: "http://localhost:11434",
  apiKey: "",
  outputLanguage: "pt-BR",
  outputFormat: "free",
  interfaceLanguage: "pt-BR",
};

describe("buildPromptPayload", () => {
  it("usa o system_prompt da persona acompanhado das regras de escopo", () => {
    const result = buildPromptPayload(
      mockPersona,
      "Conteúdo teste",
      "math",
      "simple",
      defaultSettings,
    );
    expect(result.systemPrompt).toContain("Você é o Goku, um guerreiro Saiyajin.");
    expect(result.systemPrompt).toContain("REGRAS DE ESCOPO E ESTRUTURA");
    expect(result.systemPrompt).toContain("NÃO invente nem acrescente seções extras");
  });

  it("envia personalidade, bordões e equivalências da persona, sem emojis", () => {
    const { systemPrompt } = buildPromptPayload(
      {
        ...mockPersona,
        character: { ...mockPersona.character, personality_traits: ["alegre"] },
        voice: { tone: "animado", catchphrases: ["Oi, eu sou o Goku! 🔥"] },
        cognitive_bridge: {
          metaphor_map: [
            { school_concept: "Prova", persona_equivalent: "Torneio" },
            { school_concept: "Incompleto" },
          ],
        },
      },
      "2+2",
      "math",
      "simple",
      defaultSettings,
    );
    expect(systemPrompt).toContain("Personalidade: alegre");
    expect(systemPrompt).toContain("Tom de voz: animado");
    expect(systemPrompt).toContain("Bordões: Oi, eu sou o Goku!\n");
    expect(systemPrompt).toContain("Prova = Torneio");
    expect(systemPrompt).not.toContain("Incompleto");
  });

  it("pede imersão preservando os dados e não oferece título literal para copiar", () => {
    const { rewriteInstruction } = buildPromptPayload(
      mockPersona,
      "2+2",
      "math",
      "simple",
      defaultSettings,
    );
    expect(rewriteInstruction).toContain("IMERSÃO NO UNIVERSO DA PERSONA");
    expect(rewriteInstruction).toContain("Mantenha idênticos os números");
    expect(rewriteInstruction).toContain("copie o enunciado, o texto de apoio e as alternativas SEM mudar nada");
    expect(rewriteInstruction).toContain("Narre em primeira pessoa");
    expect(rewriteInstruction).not.toContain("Título da Atividade");
  });

  it("inclui a instrução de reescrita da persona", () => {
    const result = buildPromptPayload(
      mockPersona,
      "2+2=4",
      "math",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction).toContain(
      "Adapte o conteúdo usando referências",
    );
  });

  it("inclui a adaptação da disciplina selecionada", () => {
    const result = buildPromptPayload(
      mockPersona,
      "Força = massa × aceleração",
      "math",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction).toContain("Use batalhas e power levels");
  });

  it("inclui a instrução de dificuldade", () => {
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "math",
      "advanced",
      defaultSettings,
    );
    expect(result.rewriteInstruction).toContain(
      "Complexidade de estratégia contra Jiren",
    );
  });

  it("inclui o conteúdo original no prompt", () => {
    const content =
      "A mitocôndria é a organela responsável pela respiração celular.";
    const result = buildPromptPayload(
      mockPersona,
      content,
      "science",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction).toContain(content);
    expect(result.rewriteInstruction).toContain("<CONTEUDO_ORIGINAL>");
  });

  it("usa Ollama como provider no modo offline", () => {
    const offlineSettings = {
      ...defaultSettings,
      mode: "offline" as const,
      ollamaModel: "phi3",
    };
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "math",
      "simple",
      offlineSettings,
    );
    expect(result.provider).toBe("ollama");
    expect(result.model).toBe("phi3");
  });

  it("usa o provider configurado no modo online", () => {
    const onlineSettings = {
      ...defaultSettings,
      mode: "online" as const,
      provider: "anthropic",
      model: "claude-3-opus",
    };
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "math",
      "simple",
      onlineSettings,
    );
    expect(result.provider).toBe("anthropic");
    expect(result.model).toBe("claude-3-opus");
  });

  it("usa modelo placeholder quando model é vazio", () => {
    const onlineSettings = {
      ...defaultSettings,
      mode: "online" as const,
      provider: "openai",
      model: "",
    };
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "math",
      "simple",
      onlineSettings,
    );
    expect(result.model).toBe("gpt-5.4");
  });

  it("lida com persona sem pedagogy (campos opcionais)", () => {
    const barePersona: Persona = {
      meta: { id: "teste", display_name: "Teste" },
      character: { universe: "Test", role: "Tester" },
      prompts: { system_prompt: "Sys prompt", rewrite_instruction: "Rewrite" },
    };
    const result = buildPromptPayload(
      barePersona,
      "Conteúdo",
      "math",
      "simple",
      defaultSettings,
    );
    expect(result.systemPrompt).toContain("Sys prompt");
    expect(result.rewriteInstruction).toContain("Rewrite");
    expect(result.rewriteInstruction).toContain("Conteúdo");
  });

  it("lida com disciplina não mapeada na persona", () => {
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "art",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction).not.toContain("Adaptação para");
  });

  // ── outputFormat ─────────────────────────────────────────────────────────────
  // Esta é a regra de negócio mais ignorada nos testes - o FORMAT_INSTRUCTIONS
  // muda completamente o que a IA vai produzir (prova, resumo, etc.)

  it("injeta instrução PROVA ESCOLAR quando outputFormat é 'exam'", () => {
    const settings: Settings = { ...defaultSettings, outputFormat: "exam" };
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", settings);

    // A regra de negócio: formato injetado como bloco específico no prompt
    expect(result.rewriteInstruction).toContain("FORMATO DE SAÍDA OBRIGATÓRIO");
    expect(result.rewriteInstruction).toContain("PROVA ESCOLAR");
  });

  it("injeta instrução RESUMO DIDÁTICO quando outputFormat é 'summary'", () => {
    const settings: Settings = { ...defaultSettings, outputFormat: "summary" };
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", settings);

    expect(result.rewriteInstruction).toContain("RESUMO DIDÁTICO");
  });

  it("injeta instrução LISTA DE EXERCÍCIOS quando outputFormat é 'exercises'", () => {
    const settings: Settings = { ...defaultSettings, outputFormat: "exercises" };
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", settings);

    expect(result.rewriteInstruction).toContain("LISTA DE EXERCÍCIOS");
  });

  it("NÃO injeta bloco de formato quando outputFormat é 'free'", () => {
    // Regra negativa crítica: 'free' não deve poluir o prompt com instruções rígidas
    const settings: Settings = { ...defaultSettings, outputFormat: "free" };
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", settings);

    expect(result.rewriteInstruction).not.toContain("FORMATO DE SAÍDA OBRIGATÓRIO");
  });

  // ── outputLanguage ────────────────────────────────────────────────────────────

  it("injeta instrução de idioma quando outputLanguage não é 'pt-BR'", () => {
    const settings: Settings = { ...defaultSettings, outputLanguage: "en" };
    const result = buildPromptPayload(mockPersona, "Content", "math", "simple", settings);

    expect(result.rewriteInstruction).toContain("Responda inteiramente em");
    // OUTPUT_LANGUAGES["en"] retorna "English" (nome nativo / autonymous)
    expect(result.rewriteInstruction).toContain("English");
  });

  it("NÃO injeta instrução de idioma quando outputLanguage é 'pt-BR' (padrão)", () => {
    // pt-BR é o default - instrução de idioma seria ruído desnecessário no prompt
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", defaultSettings);

    expect(result.rewriteInstruction).not.toContain("Responda inteiramente em");
  });

  it("combina formato E idioma corretamente no mesmo prompt", () => {
    const settings: Settings = {
      ...defaultSettings,
      outputFormat: "exam",
      outputLanguage: "es",
    };
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", settings);

    // Ambos os blocos devem estar presentes - testa a composição do prompt
    expect(result.rewriteInstruction).toContain("PROVA ESCOLAR");
    expect(result.rewriteInstruction).toContain("Responda inteiramente em");
  });

  // ── Modo manual ─────────────────────────────────────────────────────────────

  it("modo manual retorna systemPrompt com identidade e regras de escopo", () => {
    const manualSettings: Settings = {
      ...defaultSettings,
      mode: "manual" as const,
    };
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "math",
      "simple",
      manualSettings,
    );
    expect(result.systemPrompt).toContain("Você é o Goku, um guerreiro Saiyajin.");
    expect(result.systemPrompt).toContain("REGRAS DE ESCOPO E ESTRUTURA");
  });

  // ── Provedores não testados ──────────────────────────────────────────────────

  it("usa placeholder correto para provider groq", () => {
    const settings: Settings = {
      ...defaultSettings,
      mode: "online" as const,
      provider: "groq",
      model: "",
    };
    const result = buildPromptPayload(mockPersona, "Texto", "math", "simple", settings);
    expect(result.model).toBe("llama-3.3-70b-versatile");
  });

  it("usa placeholder correto para provider openrouter", () => {
    const settings: Settings = {
      ...defaultSettings,
      mode: "online" as const,
      provider: "openrouter",
      model: "",
    };
    const result = buildPromptPayload(mockPersona, "Texto", "math", "simple", settings);
    expect(result.model).toBe("anthropic/claude-sonnet-4.6");
  });

  // ── outputFormat lesson_plan ─────────────────────────────────────────────────

  it("injeta instrução PLANO DE AULA quando outputFormat é 'lesson_plan'", () => {
    const settings: Settings = { ...defaultSettings, outputFormat: "lesson_plan" };
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", settings);

    expect(result.rewriteInstruction).toContain("PLANO DE AULA");
    expect(result.rewriteInstruction).toContain("FORMATO DE SAÍDA OBRIGATÓRIO");
  });

  it("inclui regras de escrita limpa e concisão proporcional (sem emojis, travessão moderado, sem LaTeX, sem crases e sem seções extras)", () => {
    const result = buildPromptPayload(mockPersona, "Conteúdo", "math", "simple", defaultSettings);
    expect(result.rewriteInstruction).toContain("NÃO use emojis");
    expect(result.rewriteInstruction).toContain("travessão");
    expect(result.rewriteInstruction).toContain("LaTeX");
    expect(result.rewriteInstruction).toContain("crases");
    expect(result.rewriteInstruction).toContain("EXTENSÃO PROPORCIONAL E CONCISÃO");
    expect(result.rewriteInstruction).toContain("NÃO inclua gabarito");
  });

  it("sanitiza cláusulas legadas de desafio, glossário e simulado de personas importadas", () => {
    const legacyPersona: Persona = {
      meta: { id: "legacy-ninja", display_name: "Legacy Ninja" },
      character: { universe: "Naruto", role: "Sensei" },
      prompts: {
        system_prompt:
          "Você é um sensei. Regras: (1) Tom encorajador. (2) 'Missão Ninja' ao final. (3) Simulado limpo. (4) Glossário. (5) 100% seguro.",
        rewrite_instruction:
          "Reescreva no universo ninja. Mantenha TODO o conteúdo. Ao final de cada seção, inclua uma 'Missão Ninja' como desafio prático. Finalize com glossário temático e simulado limpo (sem referências ao anime).",
      },
    };

    const result = buildPromptPayload(
      legacyPersona,
      "Questão 1. Quanto é 2 + 2?",
      "math",
      "simple",
      defaultSettings,
    );

    expect(result.systemPrompt).toContain("(1) Tom encorajador. (2) 100% seguro.");
    expect(result.systemPrompt).not.toContain("Missão Ninja");
    expect(result.systemPrompt).not.toContain("Simulado limpo");
    expect(result.rewriteInstruction).toContain("Reescreva no universo ninja.");
    expect(result.rewriteInstruction).not.toContain("Missão Ninja");
    expect(result.rewriteInstruction).not.toContain("Finalize com glossário");
  });

  it("não remove regras que proíbem seções extras nem menções neutras em personas", () => {
    const sp =
      "Você é o Goku. Regras: (1) Energia alta. (2) NÃO adicione seções extras como 'Glossário' ou 'Gabarito'.";
    expect(sanitizePersonaSystemPrompt(sp)).toBe(sp);

    const ri =
      "Adapte o texto sem adicionar novas perguntas, desafios extras, gabarito ou glossário.";
    expect(sanitizePersonaRewriteInstruction(ri)).toBe(ri);
  });

  it("formatos summary, exercises e lesson_plan não induzem geração de simulado limpo da persona", () => {
    for (const fmt of ["summary", "exercises", "lesson_plan"] as const) {
      const result = buildPromptPayload(
        mockPersona,
        "Conteúdo",
        "math",
        "simple",
        { ...defaultSettings, outputFormat: fmt },
      );
      expect(result.rewriteInstruction).not.toContain("simulado limpo");
    }
  });

  // ── Edge cases ──────────────────────────────────────────────────────────────

  it("lida com persona completamente vazia sem quebrar", () => {
    const emptyPersona: Persona = {
      meta: { id: "vazio", display_name: "Vazio" },
      character: { universe: "", role: "" },
    };
    const result = buildPromptPayload(
      emptyPersona,
      "Conteúdo",
      "math",
      "simple",
      defaultSettings,
    );
    // Não deve lançar erro
    expect(result).toBeDefined();
    expect(result.systemPrompt).toBeDefined();
  });

  it("lida com conteúdo contendo caracteres especiais e emojis", () => {
    const content = "Matemática 📐 com acentuação: ção, áéíóú, ãõ. Símbolos: ≈≠≤≥";
    const result = buildPromptPayload(
      mockPersona,
      content,
      "math",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction).toContain("📐");
    expect(result.rewriteInstruction).toContain("≈≠≤≥");
  });

  it("lida com conteúdo muito longo sem quebrar", () => {
    const longContent = "Parágrafo de teste. ".repeat(500);
    const result = buildPromptPayload(
      mockPersona,
      longContent,
      "general",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction.length).toBeGreaterThan(longContent.length);
  });

  it("não injeta adaptação de disciplina para subject não mapeado", () => {
    const result = buildPromptPayload(
      mockPersona,
      "Texto sobre filosofia",
      "philosophy",
      "simple",
      defaultSettings,
    );
    expect(result.rewriteInstruction).not.toContain("Adaptação para");
  });

  // ── Difficulty fallback ────────────────────────────────────────────────────

  it("usa nível 'simple' como fallback para difficulty inválida", () => {
    const result = buildPromptPayload(
      mockPersona,
      "Texto",
      "math",
      "ultra-hard-invalid", // valor inválido não mapeado
      defaultSettings,
    );
    // Deve incluir a instrução do nível 'simple', não lançar erro
    expect(result.rewriteInstruction).toContain("Explique como se fosse para o Gohan criança");
  });
});
