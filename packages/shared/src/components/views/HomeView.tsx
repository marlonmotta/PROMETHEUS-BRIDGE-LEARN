/**
 * @module HomeView
 * @description Tela inicial da aplicação PBL.
 *
 * - Cabeçalho split com ação principal única (+ Nova Adaptação)
 * - Faixa de métricas unificada com divisores hairline
 * - Guia visual de 3 passos para novos usuários (quando histórico está vazio)
 * - Lista acessível de atividades recentes
 */

import { memo } from "react";
import { type HistoryItem, type Settings, type View } from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import { useI18n } from "@pbl/shared/i18n";

interface Props {
  /** Número total de personas disponíveis no catálogo */
  personaCount: number;
  /** Histórico completo de adaptações realizadas */
  history: HistoryItem[];
  /** Configurações globais (usada para exibir o modo de IA ativo) */
  settings: Settings;
  /** Callback para iniciar o fluxo de nova adaptação */
  onNewAdaptation: () => void;
  /** Callback para carregar uma adaptação do histórico */
  onLoadHistory: (item: HistoryItem) => void;
  /** Callback para excluir um item do histórico por índice */
  onDeleteHistory: (index: number) => void;
  /** Callback opcional para atalhos da faixa de status */
  onNavigate?: (view: View) => void;
}

export default memo(function HomeView({
  personaCount,
  history,
  settings,
  onNewAdaptation,
  onLoadHistory,
  onDeleteHistory,
  onNavigate,
}: Props) {
  const { t } = useI18n();
  const aiMode =
    settings.mode === "offline"
      ? "Ollama"
      : settings.mode === "manual"
        ? t("dashboard.aiModeManual")
        : settings.provider;

  const modeDotClass =
    settings.mode === "offline"
      ? "bg-ok"
      : settings.mode === "online"
        ? "bg-accent"
        : "bg-gold";

  const stats: {
    id: string;
    value: string | number;
    label: string;
    mono?: boolean;
    dot?: string;
    target?: View;
  }[] = [
    {
      id: "personas",
      value: personaCount,
      label: t("home.stats.personas"),
      mono: true,
      target: "manager",
    },
    {
      id: "history",
      value: history.length,
      label: t("home.stats.adaptations"),
      mono: true,
      target: "history",
    },
    {
      id: "ai-mode",
      value: aiMode,
      label: t("home.stats.mode"),
      dot: modeDotClass,
      target: "settings",
    },
  ];

  const guideSteps = [
    {
      num: "01",
      title: t("home.guideStep1Title"),
      desc: t("home.guideStep1Desc"),
    },
    {
      num: "02",
      title: t("home.guideStep2Title"),
      desc: t("home.guideStep2Desc"),
    },
    {
      num: "03",
      title: t("home.guideStep3Title"),
      desc: t("home.guideStep3Desc"),
    },
  ];

  return (
    <section className="space-y-8">
      {/* Header split: título + ação principal única */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div>
          <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.03em] text-txt leading-tight">
            {t("home.welcome")}
          </h1>
          <p className="text-[14px] text-txt-2 mt-1.5 leading-relaxed">
            {t("home.subtitle")}
          </p>
        </div>

        <button
          onClick={onNewAdaptation}
          className="pbl-btn-primary h-11 px-5 text-[14px] w-full sm:w-auto shrink-0"
        >
          <Icon name="plus" size={17} />
          {t("home.newAdaptation")}
        </button>
      </header>

      {/* Faixa de status unificada */}
      <div className="bg-bg-2 border border-border rounded grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border overflow-hidden">
        {stats.map((s) => {
          const inner = (
            <>
              <span className="text-[12px] font-medium text-txt-3">
                {s.label}
              </span>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {s.dot && (
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${s.dot}`}
                    />
                  )}
                  <span
                    className={`text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-txt leading-tight truncate ${
                      s.mono ? "font-mono tabular-nums" : ""
                    }`}
                  >
                    {s.value}
                  </span>
                </div>
                {onNavigate && s.target && (
                  <Icon
                    name="arrow-right"
                    size={14}
                    className="text-txt-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0"
                  />
                )}
              </div>
            </>
          );

          if (onNavigate && s.target) {
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onNavigate(s.target!)}
                className="group px-5 py-4 flex flex-col gap-1 text-left hover:bg-bg-3/50 transition-colors"
              >
                {inner}
              </button>
            );
          }

          return (
            <div key={s.id} className="px-5 py-4 flex flex-col gap-1">
              {inner}
            </div>
          );
        })}
      </div>

      {/* Guia de primeiro acesso (3 passos) quando não há histórico */}
      {history.length === 0 ? (
        <div className="space-y-4">
          <h2 className="text-[14px] font-semibold text-txt">
            {t("home.guideTitle")}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {guideSteps.map((step) => (
              <div
                key={step.num}
                className="bg-bg-2 border border-border rounded p-5 flex flex-col gap-2"
              >
                <span className="text-[12px] font-mono text-accent font-medium">
                  {step.num}
                </span>
                <h3 className="text-[14px] font-semibold text-txt leading-snug">
                  {step.title}
                </h3>
                <p className="text-[13px] text-txt-2 leading-relaxed">
                  {step.desc}
                </p>
              </div>
            ))}
          </div>
          <p className="text-[13px] text-txt-2 pt-1">
            {t("home.emptyHistory")}{" "}
            <button
              type="button"
              onClick={onNewAdaptation}
              className="text-accent hover:text-accent-2 font-medium underline underline-offset-4 transition-colors"
            >
              {t("home.newAdaptation")}
            </button>
          </p>
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-[14px] font-semibold text-txt">
              {t("home.recentHistory")}
            </h2>
            <span className="text-[12px] font-mono text-txt-3 tabular-nums">
              {Math.min(history.length, 5)} / {history.length}
            </span>
          </div>

          <div className="bg-bg-2 border border-border rounded divide-y divide-border overflow-hidden">
            {history.slice(0, 5).map((item, i) => (
              <div
                key={`${item.date}-${item.persona}-${i}`}
                className="group flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 hover:bg-bg-3/70 transition-colors min-w-0"
              >
                <button
                  type="button"
                  className="cursor-pointer flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 text-left"
                  onClick={() => onLoadHistory(item)}
                >
                  <span className="text-[14px] font-medium text-txt truncate">
                    {item.persona}
                  </span>
                  <div className="flex items-center gap-2 flex-wrap text-[12px] text-txt-2">
                    {item.subject && (
                      <span className="bg-bg-3 border border-border text-txt-2 text-[12px] px-2 py-0.5 rounded-sm truncate max-w-[180px]">
                        {item.subject}
                      </span>
                    )}
                    <span className="text-txt-3 font-mono text-[12px] tabular-nums">
                      {item.date}
                    </span>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteHistory(i)}
                  aria-label={t("a11y.deleteAdaptationOf", {
                    persona: item.persona,
                  })}
                  className="text-txt-3 hover:text-danger hover:bg-danger/10 rounded-sm p-2 sm:p-1.5 transition-colors shrink-0"
                >
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
});
