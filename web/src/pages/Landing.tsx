import { useState } from "react";
import { Link } from "react-router-dom";
import Icon from "@pbl/shared/components/Icon";

interface PedagogySample {
  id: string;
  label: string;
  subject: string;
  persona: string;
  original: string;
  adapted: string;
}

const SAMPLES: PedagogySample[] = [
  {
    id: "math",
    label: "Matemática",
    subject: "Frações e MMC",
    persona: "Albert Einstein",
    original:
      "Calcule 3/4 + 1/2. Para somar frações com denominadores diferentes, primeiro encontre o mínimo múltiplo comum (MMC) dos denominadores.",
    adapted:
      "Imagine duas réguas com escalas diferentes: uma dividida em 4 partes e outra em 2. Antes de somar 3/4 e 1/2, precisamos calibrar os dois instrumentos na mesma medida. Como 4 é múltiplo de 2, 1/2 equivale a 2/4. Agora sim: 3/4 + 2/4 = 5/4.",
  },
  {
    id: "science",
    label: "Ciências",
    subject: "Fotossíntese",
    persona: "Sherlock Holmes",
    original:
      "Explique o processo de fotossíntese, citando os elementos necessários para a produção de glicose e liberação de oxigênio pelas plantas.",
    adapted:
      "Observe as pistas sobre a folha: luz solar, água absorvida pelas raízes e gás carbônico do ar. Quando combinamos esses três indícios dentro dos cloroplastos, a planta sintetiza glicose para sobreviver e libera oxigênio como evidência final.",
  },
  {
    id: "portuguese",
    label: "Português",
    subject: "Interpretação e coerência",
    persona: "Naruto Uzumaki",
    original:
      "Releia o parágrafo e identifique o conectivo que estabelece relação de causa e consequência entre as duas orações.",
    adapted:
      "Em uma missão em equipe, cada passo leva ao próximo! Releia o trecho e encontre a palavra que liga o motivo ao resultado da ação. Sem esse elo, a história perde o sentido e ninguém entende o plano.",
  },
];

const CAPABILITIES = [
  {
    title: "Mais de 220 personagens pedagógicos",
    desc: "Perfis de ciências, literatura, animes, jogos e esportes com vocabulário, tom de voz e faixas etárias definidas.",
  },
  {
    title: "Gratuito no modo manual, sem cadastro",
    desc: "Gere o pedido estruturado em um clique e cole no ChatGPT, Gemini ou Claude, ou conecte sua chave de API para resposta automática.",
  },
  {
    title: "Importação de provas e saída pronta para imprimir",
    desc: "Envie arquivos Word, PDF, texto ou fotos de folhas de exercícios e baixe o material adaptado em PDF escolar, Word (.docx) ou HTML.",
  },
  {
    title: "Privacidade local e opção sem internet",
    desc: "Atividades, favoritos e chaves ficam armazenados apenas no seu aparelho. No app desktop, você também pode rodar modelos locais com Ollama.",
  },
];

export default function Landing() {
  const [activeSampleId, setActiveSampleId] = useState(SAMPLES[0].id);
  const sample = SAMPLES.find((s) => s.id === activeSampleId) ?? SAMPLES[0];

  return (
    <>
      {/* ── Hero editorial ─────────────────────────────────────── */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16 md:py-24">
          <div className="max-w-3xl">
            <p className="text-[12px] font-mono text-accent tracking-[0.04em] mb-4">
              OPEN SOURCE · GRATUITO PARA ESCOLAS, PROFESSORES E FAMÍLIAS
            </p>

            <h1 className="text-3xl sm:text-5xl md:text-[54px] font-semibold text-txt leading-[1.08] tracking-[-0.035em]">
              Adapte provas e atividades para o universo que o aluno ama
            </h1>

            <p className="mt-5 text-[15px] sm:text-[17px] text-txt-2 max-w-2xl leading-relaxed">
              Escolha entre mais de{" "}
              <strong className="text-txt font-medium">220 personagens</strong>,
              cole sua atividade e receba o mesmo conteúdo pedagógico contado na
              linguagem que o estudante já compreende.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <Link
                to="/app"
                className="pbl-btn-primary h-11 px-6 text-[14px]"
              >
                <span>Acessar Web App</span>
                <Icon name="arrow-right" size={15} />
              </Link>
              <a
                href="https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN/releases"
                target="_blank"
                rel="noopener noreferrer"
                className="pbl-btn-secondary h-11 px-6 text-[14px]"
              >
                <Icon name="download" size={15} />
                <span>Baixar para Computador</span>
              </a>
            </div>
          </div>

          {/* Interactive Before / After pedagogy demonstration */}
          <div className="mt-14 bg-bg-2 border border-border rounded overflow-hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-border">
              <div className="text-[13px] font-medium text-txt">
                Veja na prática:{" "}
                <span className="text-txt-2 font-normal">{sample.subject}</span>
              </div>
              <div
                role="tablist"
                aria-label="Exemplos por disciplina"
                className="flex items-center gap-1 flex-wrap"
              >
                {SAMPLES.map((item) => {
                  const active = item.id === sample.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveSampleId(item.id)}
                      className={`px-3 py-1.5 rounded-[6px] text-[12px] font-medium transition-colors ${
                        active
                          ? "bg-bg-3 text-txt border border-border-strong"
                          : "text-txt-2 hover:text-txt border border-transparent"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
              <div className="p-5 sm:p-6 space-y-2.5">
                <div className="text-[12px] font-mono text-txt-3">
                  ATIVIDADE ORIGINAL
                </div>
                <p className="text-[14px] sm:text-[15px] text-txt-2 leading-relaxed">
                  “{sample.original}”
                </p>
              </div>
              <div className="p-5 sm:p-6 space-y-2.5 bg-bg/40">
                <div className="text-[12px] font-mono text-accent">
                  ADAPTADA COM {sample.persona.toUpperCase()}
                </div>
                <p className="text-[14px] sm:text-[15px] text-txt leading-relaxed">
                  “{sample.adapted}”
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Product Preview ────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-16 md:py-20">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div className="max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-semibold text-txt tracking-[-0.025em]">
              Tudo na mesma tela, em três passos diretos
            </h2>
            <p className="mt-2.5 text-[14px] sm:text-[15px] text-txt-2 leading-relaxed">
              Ideal para estudantes neurodivergentes (TDAH, TEA, hiperfoco) e
              para qualquer turma que aprende melhor quando a matéria conversa
              com seus interesses.
            </p>
          </div>
          <div className="text-[12px] font-mono text-txt-3 tabular-nums shrink-0">
            Web · Windows · macOS · Linux
          </div>
        </div>

        <div className="rounded overflow-hidden border border-border bg-bg-2">
          <img
            src="/mockup-desktop.webp"
            alt="Tela do aplicativo PBL mostrando seleção de personagem, editor de atividade e resultado adaptado"
            className="w-full h-auto block"
          />
        </div>
      </section>

      {/* ── Capabilities (editorial list, hairline dividers) ───── */}
      <section className="bg-bg-2 border-y border-border">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16 md:py-20">
          <div className="max-w-2xl mb-10">
            <h2 className="text-2xl sm:text-3xl font-semibold text-txt tracking-[-0.025em]">
              Feito para o ritmo real da sala de aula
            </h2>
            <p className="mt-2.5 text-[14px] sm:text-[15px] text-txt-2 leading-relaxed">
              Sem treinamento técnico nem configurações obrigatórias para começar.
            </p>
          </div>

          <div className="grid md:grid-cols-2 border-t border-border">
            {CAPABILITIES.map((cap, idx) => (
              <div
                key={cap.title}
                className={`py-6 sm:py-7 border-b border-border space-y-2 ${
                  idx % 2 === 0 ? "md:pr-8" : "md:pl-8 md:border-l"
                }`}
              >
                <div className="text-[12px] font-mono text-accent">
                  0{idx + 1}
                </div>
                <h3 className="text-[16px] font-semibold text-txt tracking-[-0.01em]">
                  {cap.title}
                </h3>
                <p className="text-[14px] text-txt-2 leading-relaxed">
                  {cap.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Final CTA ──────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-16 md:py-20">
        <div className="bg-bg-2 border border-border rounded p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="text-xl sm:text-2xl font-semibold text-txt tracking-[-0.02em]">
              Experimente sua primeira adaptação agora
            </h2>
            <p className="mt-2 text-[14px] text-txt-2 leading-relaxed">
              Abra direto no navegador, teste com o exemplo pronto e baixe em
              PDF ou Word em menos de um minuto.
            </p>
          </div>
          <Link
            to="/app"
            className="pbl-btn-primary h-11 px-6 text-[14px] shrink-0"
          >
            <span>Começar a usar agora</span>
            <Icon name="arrow-right" size={15} />
          </Link>
        </div>
      </section>
    </>
  );
}
