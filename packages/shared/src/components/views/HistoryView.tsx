/**
 * @module HistoryView
 * @description Exibe o histórico de todas as atividades adaptadas, com busca rápida,
 * menu de exportação descritivo e confirmação acessível para limpeza total.
 */

import { memo, useDeferredValue, useMemo, useState } from "react";
import { type HistoryItem } from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import ExportMenu from "@pbl/shared/components/ExportMenu";
import ConfirmDialog from "@pbl/shared/components/ConfirmDialog";
import { useI18n } from "@pbl/shared/i18n";

interface Props {
  history: HistoryItem[];
  onLoadHistory: (item: HistoryItem) => void;
  onDeleteHistory: (index: number) => void;
  onClearHistory: () => void;
  onExport?: (content: string, format: string) => void;
  onNewAdaptation?: () => void;
}

export default memo(function HistoryView({
  history,
  onLoadHistory,
  onDeleteHistory,
  onClearHistory,
  onExport,
  onNewAdaptation,
}: Props) {
  const { t } = useI18n();
  const [confirmClear, setConfirmClear] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return history
      .map((item, originalIndex) => ({ item, originalIndex }))
      .filter(({ item }) => {
        if (!q) return true;
        return (
          item.persona.toLowerCase().includes(q) ||
          item.subject.toLowerCase().includes(q) ||
          (item.result || "").toLowerCase().includes(q) ||
          (item.content || "").toLowerCase().includes(q)
        );
      });
  }, [history, deferredQuery]);

  if (history.length === 0) {
    return (
      <section className="space-y-6">
        <header className="pb-6 border-b border-border">
          <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.03em] text-txt leading-tight">
            {t("history.title")}
          </h1>
        </header>

        <div className="bg-bg-2 border border-border rounded p-10 flex flex-col items-center justify-center text-center">
          <div className="w-12 h-12 rounded-sm bg-bg-3 border border-border flex items-center justify-center text-txt-3 mb-4">
            <Icon name="clock" size={22} />
          </div>
          <h2 className="text-[16px] font-semibold text-txt mb-1.5">
            {t("history.empty")}
          </h2>
          <p className="text-[13px] text-txt-2 max-w-sm leading-relaxed">
            {t("history.emptyHint")}
          </p>
          {onNewAdaptation && (
            <button
              type="button"
              onClick={onNewAdaptation}
              className="pbl-btn-primary h-10 px-4 text-[13px] mt-5"
            >
              <Icon name="plus" size={15} />
              {t("history.startFirst")}
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-border">
        <div>
          <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.03em] text-txt leading-tight">
            {t("history.title")}
          </h1>
          <p className="text-[13px] text-txt-2 mt-1 tabular-nums">
            {t("history.countLabel", { count: String(history.length) })}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setConfirmClear(true)}
          className="pbl-btn-danger text-[13px] h-10 sm:h-9 px-3.5 w-full sm:w-auto shrink-0"
        >
          <Icon name="trash" size={14} />
          {t("history.clearAll")}
        </button>
      </header>

      {/* Busca rápida no histórico */}
      <div className="relative">
        <Icon
          name="search"
          size={14}
          className="text-txt-3 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
        />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation();
              setQuery("");
            }
          }}
          placeholder={t("history.searchPlaceholder")}
          aria-label={t("history.searchPlaceholder")}
          className="pbl-field w-full h-10 bg-bg-2 border border-border rounded-sm text-txt placeholder:text-txt-3 text-[13px] pl-10 pr-9"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label={t("a11y.clearSearch")}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-sm text-txt-3 hover:text-txt hover:bg-bg-3 transition-colors"
          >
            <Icon name="x" size={13} />
          </button>
        )}
      </div>

      <div className="flex flex-col gap-3">
        {filtered.map(({ item, originalIndex }) => (
          <article
            key={`${item.date}-${originalIndex}`}
            className="pbl-cv-row bg-bg-2 border border-border rounded p-4 sm:p-5 hover:border-border-strong transition-colors min-w-0"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[15px] font-semibold text-txt">
                    {item.persona}
                  </span>
                  {item.subject && (
                    <span className="text-[12px] text-txt-2 bg-bg-3 border border-border px-2 py-0.5 rounded-sm">
                      {item.subject}
                    </span>
                  )}
                </div>
                <div className="text-[12px] font-mono text-txt-3 tabular-nums mt-1">
                  {item.date}
                </div>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                {onExport && (
                  <ExportMenu
                    compact
                    onExport={(fmt) =>
                      onExport(item.result || item.content, fmt)
                    }
                  />
                )}
                <button
                  type="button"
                  onClick={() => onLoadHistory(item)}
                  className="pbl-btn-secondary text-[12px] px-3 py-1.5 sm:py-1"
                >
                  {t("history.load")}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteHistory(originalIndex)}
                  aria-label={t("a11y.deleteAdaptation")}
                  className="text-txt-3 hover:text-danger hover:bg-danger/10 rounded-sm p-2 sm:p-1.5 transition-colors"
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            </div>

            {item.result && (
              <div className="bg-bg border border-border rounded-sm px-4 py-3 text-[13px] text-txt-2 leading-relaxed line-clamp-3 whitespace-pre-wrap">
                {item.result}
              </div>
            )}
          </article>
        ))}

        {filtered.length === 0 && (
          <div className="bg-bg-2 border border-border rounded p-8 text-center text-[13px] text-txt-2">
            {t("history.noResults")}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmClear}
        title={t("history.clearConfirm")}
        description={t("settings.clearHistoryWarning", {
          count: String(history.length),
        })}
        cancelLabel={t("history.cancel")}
        confirmLabel={t("history.confirm")}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          onClearHistory();
          setConfirmClear(false);
        }}
      />
    </section>
  );
});
