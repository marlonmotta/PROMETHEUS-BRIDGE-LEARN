import { Link } from "react-router-dom";
import {
  Github,
  BookOpen,
  Users,
  Heart,
  ArrowRight,
  Shield,
} from "lucide-react";

export default function About() {
  return (
    <div className="mx-auto max-w-4xl px-6 py-16 md:py-20 space-y-14">
      {/* Header */}
      <header className="pb-8 border-b border-border">
        <h1 className="text-3xl md:text-5xl font-semibold text-txt tracking-[-0.03em] leading-tight">
          Sobre o PBL
        </h1>
        <p className="mt-4 text-base md:text-lg text-txt-2 leading-relaxed max-w-2xl">
          PROMETHEUS · BRIDGE · LEARN é um projeto aberto e gratuito que ajuda
          professores, escolas e famílias a adaptar atividades pedagógicas para
          o universo de interesse de cada estudante.
        </p>
      </header>

      {/* Filosofia */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-txt flex items-center gap-2">
          <Heart size={18} className="text-accent" />
          Por que criamos o PBL
        </h2>
        <div className="bg-bg-2 border border-border rounded p-6 space-y-4">
          <blockquote className="text-base md:text-lg text-txt italic border-l-2 border-accent pl-4">
            “A IA veste a máscara do universo que o aluno ama — e traduz a
            educação pelo canal que ele já compreende.”
          </blockquote>
          <p className="text-[14px] text-txt-2 leading-relaxed">
            Muitos estudantes — especialmente alunos neurodivergentes (TDAH,
            autismo, hiperfoco ou deficiência intelectual) — não têm dificuldade
            com a matéria em si, mas com a forma distante como ela é apresentada.
            Quando o mesmo conteúdo pedagógico é explicado pelo personagem que
            eles já gostam, o engajamento e a compreensão mudam completamente.
          </p>
        </div>
      </section>

      {/* Como o projeto se organiza */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-txt flex items-center gap-2">
          <BookOpen size={18} className="text-accent" />
          Como funciona na prática
        </h2>
        <div className="grid md:grid-cols-3 gap-4">
          {[
            {
              title: "Personagens pedagógicos",
              desc: "Mais de 220 perfis com vocabulário, tom de voz e pontes didáticas pensadas para cada faixa etária.",
            },
            {
              title: "Feito para qualquer pessoa",
              desc: "Funciona no navegador ou no computador, com modo gratuito de copiar e colar ou conexão automática com IA.",
            },
            {
              title: "Privacidade em primeiro lugar",
              desc: "Suas provas, favoritos e configurações ficam salvos somente no seu dispositivo, sem cadastro obrigatório.",
            },
          ].map((item) => (
            <div
              key={item.title}
              className="bg-bg-2 border border-border rounded p-5 space-y-2"
            >
              <h3 className="text-[15px] font-semibold text-txt">
                {item.title}
              </h3>
              <p className="text-[13px] text-txt-2 leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Comunidade e Contribuição */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold text-txt flex items-center gap-2">
          <Users size={18} className="text-accent" />
          Projeto aberto à comunidade
        </h2>
        <div className="bg-bg-2 border border-border rounded p-6 space-y-5">
          <p className="text-[14px] text-txt-2 leading-relaxed">
            O PBL é 100% open source sob licença MIT. Educadores podem sugerir
            novos personagens e melhorias pedagógicas, e desenvolvedores podem
            contribuir diretamente no repositório.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to="/app" className="pbl-btn-primary h-11 px-5 text-[14px]">
              Experimentar o App
              <ArrowRight size={15} />
            </Link>
            <a
              href="https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN"
              target="_blank"
              rel="noopener noreferrer"
              className="pbl-btn-secondary h-11 px-5 text-[14px]"
            >
              <Github size={16} />
              Ver no GitHub
            </a>
          </div>
        </div>
      </section>

      {/* Nota técnica discreta */}
      <section className="pt-4 border-t border-border">
        <p className="text-xs text-txt-3 flex items-center gap-2 flex-wrap">
          <Shield size={13} />
          <span>
            Construído com React, TypeScript, Tauri e suporte a IA local
            (Ollama) e nuvem (OpenAI, Gemini, Claude, Groq e OpenRouter).
          </span>
        </p>
      </section>
    </div>
  );
}
