import { Link } from "react-router-dom";
import {
  Download,
  Brain,
  Users,
  Zap,
  BookOpen,
  Globe,
  Shield,
  ArrowRight,
} from "lucide-react";

export default function Landing() {
  return (
    <>
      {/* ── Hero ───────────────────────────────────────────────── */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-6xl px-6 py-20 md:py-28 text-center">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm bg-bg-2 border border-border text-txt-2 text-xs font-medium mb-6">
            Código aberto · Gratuito para escolas, professores e famílias
          </div>

          <h1 className="text-4xl md:text-6xl font-semibold text-txt leading-[1.08] tracking-[-0.035em] max-w-4xl mx-auto">
            Adapte provas e atividades para o universo que o aluno ama
          </h1>

          <p className="mt-6 text-base md:text-lg text-txt-2 max-w-2xl mx-auto leading-relaxed">
            Escolha entre mais de <strong className="text-txt">220 personagens</strong>{" "}
            (como Jiraiya, Batman, Goku, Einstein e muito mais), cole sua atividade e
            receba o mesmo conteúdo pedagógico contado pelo canal que o estudante
            compreende.
          </p>

          {/* CTA */}
          <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              to="/app"
              className="pbl-btn-primary h-12 px-7 text-[15px] w-full sm:w-auto"
            >
              <Globe size={17} />
              Acessar Web App
              <ArrowRight size={16} />
            </Link>
            <a
              href="https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN/releases"
              target="_blank"
              rel="noopener noreferrer"
              className="pbl-btn-secondary h-12 px-7 text-[15px] w-full sm:w-auto"
            >
              <Download size={17} />
              Baixar para Computador
            </a>
          </div>

          {/* Stats strip */}
          <div className="mt-14 max-w-2xl mx-auto bg-bg-2 border border-border rounded grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
            {[
              { value: "220+", label: "Personagens prontos" },
              { value: "Grátis", label: "Modo manual sem conta" },
              { value: "PDF e Word", label: "Pronto para imprimir" },
            ].map((stat) => (
              <div key={stat.label} className="px-5 py-4 text-center">
                <div className="text-2xl font-semibold text-txt font-mono tabular-nums">
                  {stat.value}
                </div>
                <div className="text-xs text-txt-2 mt-1">{stat.label}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Antes e Depois Real ────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="max-w-2xl mb-10">
          <h2 className="text-2xl md:text-3xl font-semibold text-txt tracking-[-0.025em]">
            O mesmo conteúdo escolar, explicado na língua do aluno
          </h2>
          <p className="mt-3 text-sm md:text-base text-txt-2 leading-relaxed">
            Ideal para alunos neurodivergentes (TDAH, TEA, hiperfoco) e para
            qualquer estudante que aprende melhor quando a matéria conversa com
            seus interesses.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-5">
          <div className="bg-bg-2 border border-border rounded p-6 flex flex-col gap-3">
            <span className="text-xs font-medium text-txt-3">
              Atividade original
            </span>
            <p className="text-[15px] text-txt-2 leading-relaxed">
              “Calcule 3/4 + 1/2. Para somar frações com denominadores
              diferentes, primeiro encontre o mínimo múltiplo comum (MMC) dos
              denominadores.”
            </p>
          </div>

          <div className="bg-bg-2 border border-accent/40 rounded p-6 flex flex-col gap-3">
            <span className="text-xs font-medium text-accent">
              Adaptada com Jiraiya Sensei
            </span>
            <p className="text-[15px] text-txt leading-relaxed">
              “Imagina que você tem 3/4 de chakra em um braço e 1/2 no outro.
              Para juntar tudo no mesmo golpe, os dois braços precisam estar na
              mesma medida! Qual o menor número que 4 e 2 dividem? 4! Então 1/2
              vira 2/4 — e 3/4 + 2/4 = 5/4.”
            </p>
          </div>
        </div>
      </section>

      {/* ── Mockup Preview ─────────────────────────────────────── */}
      <section className="mx-auto max-w-5xl px-6 pb-20">
        <div className="rounded overflow-hidden border border-border bg-bg-2">
          <img
            src="/mockup-desktop.webp"
            alt="Tela do aplicativo PBL mostrando seleção de personagem, editor de atividade e resultado adaptado"
            className="w-full h-auto block"
          />
        </div>
      </section>

      {/* ── Features ───────────────────────────────────────────── */}
      <section className="bg-bg-2 border-y border-border">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <div className="max-w-2xl mb-12">
            <h2 className="text-2xl md:text-3xl font-semibold text-txt tracking-[-0.025em]">
              Pensado para o dia a dia de professores e famílias
            </h2>
            <p className="mt-3 text-sm md:text-base text-txt-2 leading-relaxed">
              Sem treinamento técnico nem configurações complicadas.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {[
              {
                icon: <Users size={20} />,
                title: "Mais de 220 personagens",
                desc: "Animes, jogos, heróis, filmes, esportes e grandes cientistas — cada um com jeito próprio de ensinar.",
              },
              {
                icon: <Zap size={20} />,
                title: "Funciona de graça sem conta",
                desc: "No modo manual, o app cria o pedido completo para você colar no ChatGPT, Gemini ou Claude.",
              },
              {
                icon: <Brain size={20} />,
                title: "Automático ou sem internet",
                desc: "Se preferir, conecte sua chave de IA na nuvem ou rode localmente no computador via Ollama.",
              },
              {
                icon: <BookOpen size={20} />,
                title: "Pronto para a sala de aula",
                desc: "Importe provas em Word, PDF ou foto e baixe a versão adaptada pronta para imprimir ou editar.",
              },
              {
                icon: <Shield size={20} />,
                title: "Privacidade garantida",
                desc: "Suas provas, histórico e chaves ficam salvos apenas no seu aparelho — nada é guardado em servidores externos.",
              },
              {
                icon: <Globe size={20} />,
                title: "No navegador ou no computador",
                desc: "Use direto pela web ou baixe o aplicativo leve para Windows, macOS e Linux.",
              },
            ].map((feature) => (
              <div
                key={feature.title}
                className="p-6 rounded bg-bg border border-border flex flex-col gap-3"
              >
                <div className="w-9 h-9 rounded-sm bg-bg-2 border border-border flex items-center justify-center text-accent">
                  {feature.icon}
                </div>
                <h3 className="text-[15px] font-semibold text-txt">
                  {feature.title}
                </h3>
                <p className="text-[13px] text-txt-2 leading-relaxed">
                  {feature.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── 3 Passos + CTA final ───────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-6 py-20">
        <div className="text-center max-w-xl mx-auto mb-12">
          <h2 className="text-2xl md:text-3xl font-semibold text-txt tracking-[-0.025em]">
            3 passos para começar agora
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-5">
          {[
            {
              step: "01",
              title: "Escolha o personagem",
              desc: "Selecione quem o aluno admira — Naruto, Batman, Minecraft, Einstein e mais de 220 opções.",
            },
            {
              step: "02",
              title: "Cole ou importe a atividade",
              desc: "Digite o enunciado ou envie um arquivo Word, PDF ou foto da folha de exercícios.",
            },
            {
              step: "03",
              title: "Gere e imprima",
              desc: "Baixe pronto para imprimir em PDF, editar no Word ou copiar com um clique.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="p-6 rounded bg-bg-2 border border-border flex flex-col gap-2"
            >
              <div className="text-sm font-mono font-medium text-accent">
                {item.step}
              </div>
              <h3 className="text-base font-semibold text-txt">{item.title}</h3>
              <p className="text-[13px] text-txt-2 leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-12 text-center">
          <Link to="/app" className="pbl-btn-primary h-12 px-8 text-[15px]">
            Começar a usar agora
            <ArrowRight size={16} />
          </Link>
        </div>
      </section>
    </>
  );
}
