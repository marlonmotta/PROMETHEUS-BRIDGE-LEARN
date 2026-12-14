/**
 * @module ManagerView
 * @description Biblioteca de gerenciamento de personas (shared).
 *
 * - Rótulos humanos ("Catálogo oficial" / "Importada")
 * - Rolagem isolada dentro da lista do catálogo
 * - Modais acessíveis via ConfirmDialog
 */

import { memo, useDeferredValue, useMemo, useState } from "react";
import type { Persona } from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import ConfirmDialog from "@pbl/shared/components/ConfirmDialog";
import { toast } from "@pbl/shared/components/Toast";
import { useI18n } from "@pbl/shared/i18n";

interface Props {
  personas: Persona[];
  selectedPersona: Persona | null;
  importTrigger: React.ReactNode;
  onUpdateOnline: () => Promise<Persona[]>;
  onDeletePersona: (id: string) => Promise<void>;
  onPersonasChanged: (personas: Persona[]) => void;
  onSelectedPersonaChanged: (persona: Persona | null) => void;
}

export default memo(function ManagerView({
  personas,
  selectedPersona,
  importTrigger,
  onUpdateOnline,
  onDeletePersona,
  onPersonasChanged,
  onSelectedPersonaChanged,
}: Props) {
  const [updating, setUpdating] = useState(false);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [deleteTarget, setDeleteTarget] = useState<Persona | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const { t } = useI18n();

  async function updateOnline() {
    setUpdating(true);
    try {
      const novas = await onUpdateOnline();
      if (novas && novas.length > 0) {
        const ids = new Set(novas.map((p) => p.meta?.id));
        onPersonasChanged([
          ...personas.filter((p) => !ids.has(p.meta?.id)),
          ...novas.map((p) => ({ ...p, _source: "local" as const })),
        ]);
        toast(
          t("manager.updateSuccess", { count: String(novas.length) }),
          "success",
        );
      } else {
        toast(t("manager.updateUpToDate"), "info");
      }
    } catch (e) {
      toast(`${t("manager.updateError")}: ${e}`, "error");
    }
    setUpdating(false);
  }

  async function doDelete() {
    if (!deleteTarget) return;
    const id = deleteTarget.meta?.id;
    if (!id) {
      toast(t("manager.invalidId"), "error");
      setDeleteTarget(null);
      return;
    }
    try {
      await onDeletePersona(id);
      const remaining = personas.filter((p) => p.meta?.id !== id);
      onPersonasChanged(remaining);
      if (selectedPersona?.meta?.id === id) {
        if (remaining.length > 0) {
          const sorted = [...remaining].sort((a, b) =>
            (a.meta?.display_name || "").localeCompare(
              b.meta?.display_name || "",
            ),
          );
          onSelectedPersonaChanged(sorted[0]);
        } else {
          onSelectedPersonaChanged(null);
        }
      }
      toast(t("manager.deleteSuccess"), "success");
    } catch (e) {
      toast(`${t("manager.deleteError")}: ${e}`, "error");
    }
    setDeleteTarget(null);
  }

  async function doDeleteAll() {
    try {
      const ids = personas.map((p) => p.meta?.id ?? "").filter(Boolean);
      await Promise.all(ids.map((id) => onDeletePersona(id)));
      onPersonasChanged([]);
      onSelectedPersonaChanged(null);
      toast(
        t("manager.deletedCount", { count: String(personas.length) }),
        "success",
      );
    } catch (e) {
      toast(`${t("manager.deleteAllError")}: ${e}`, "error");
    }
    setConfirmDeleteAll(false);
  }

  const localPersonas = useMemo(
    () =>
      personas.filter((p) => p._source === "local" || p._source === "remote"),
    [personas],
  );

  const visiblePersonas = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return localPersonas;
    return localPersonas.filter(
      (p) =>
        (p.meta?.display_name || "").toLowerCase().includes(q) ||
        (p.character?.universe || "").toLowerCase().includes(q) ||
        (p.meta?.tags || []).some((tag) => tag.toLowerCase().includes(q)) ||
        (p.meta?.id || "").toLowerCase().includes(q),
    );
  }, [localPersonas, deferredSearch]);

  return (
    <section className="h-full flex-1 min-h-0 flex flex-col overflow-hidden gap-5 sm:gap-6 min-w-0">
      <header className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-border shrink-0">
        <div className="min-w-0">
          <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.03em] text-txt leading-tight">
            {t("manager.title")}
          </h1>
          <p className="text-[14px] text-txt-2 mt-1.5">
            {t("manager.subtitle")} ·{" "}
            <span className="font-mono text-txt font-medium tabular-nums">
              {personas.length}
            </span>{" "}
            {t("manager.personas")}
          </p>
        </div>

        {/* Ações principais (construtivas) em linha limpa */}
        <div className="flex items-center flex-wrap gap-2 shrink-0">
          {importTrigger}
          <button
            type="button"
            onClick={updateOnline}
            disabled={updating}
            className="pbl-btn-secondary h-10 px-4 text-[13px] whitespace-nowrap disabled:opacity-50"
          >
            <Icon
              name="refresh"
              size={14}
              className={updating ? "animate-spin" : ""}
            />
            {updating ? t("manager.updating") : t("manager.updateGithub")}
          </button>
        </div>
      </header>

      {/* Lista de personas — rolagem exclusivamente interna */}
      <div className="bg-bg-2 border border-border rounded flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-border shrink-0">
          <h2 className="text-[14px] font-semibold text-txt shrink-0">
            {t("manager.catalog")}{" "}
            <span className="font-mono text-txt-3 font-normal tabular-nums">
              ({personas.length} {t("manager.personas")})
            </span>
          </h2>
          <div className="flex items-center gap-2 w-full lg:w-auto min-w-0 flex-wrap sm:flex-nowrap">
            <div className="relative flex-1 min-w-[140px] lg:w-56">
              <Icon
                name="search"
                size={14}
                className="text-txt-3 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && search) {
                    e.stopPropagation();
                    setSearch("");
                  }
                }}
                placeholder={t("dashboard.searchPlaceholder")}
                aria-label={t("dashboard.searchPlaceholder")}
                className="w-full h-10 sm:h-9 bg-bg border border-border rounded-sm text-txt placeholder:text-txt-3 text-[13px] pl-9 pr-3 outline-none focus:border-accent transition-colors"
              />
            </div>
            <button
              type="button"
              onClick={() => setConfirmDeleteAll(true)}
              disabled={personas.length === 0}
              className="pbl-btn-danger h-10 sm:h-9 px-3 text-[12px] whitespace-nowrap shrink-0 disabled:opacity-40"
            >
              <Icon name="trash" size={13} /> {t("manager.deleteAll")}
            </button>
          </div>
        </div>

        {localPersonas.length === 0 ? (
          <div className="text-[13px] text-txt-3 text-center py-12 px-5">
            {t("manager.empty")}
          </div>
        ) : visiblePersonas.length === 0 ? (
          <div className="text-[13px] text-txt-3 text-center py-12 px-5">
            {t("personas.noResults")}
          </div>
        ) : (
          <div className="divide-y divide-border flex-1 min-h-0 overflow-y-auto overscroll-contain">
            {visiblePersonas.map((p) => {
              const sourceLabel =
                p._source === "local"
                  ? t("manager.sourceImported")
                  : t("manager.sourceOfficial");
              return (
                <div
                  key={p.meta?.id}
                  className="pbl-cv-row flex items-center justify-between gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 hover:bg-bg-3/50 transition-colors min-w-0"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-medium text-txt truncate">
                        {p.meta?.display_name}
                      </span>
                      <span className="text-[11px] text-txt-2 bg-bg border border-border px-2 py-0.5 rounded-sm shrink-0">
                        {sourceLabel}
                      </span>
                    </div>
                    <div className="text-[12px] text-txt-2 mt-0.5 flex items-center gap-2 truncate">
                      <span className="text-gold truncate">
                        {p.character?.universe}
                      </span>
                      {p.character?.role && (
                        <>
                          <span className="text-txt-3">·</span>
                          <span className="text-txt-3 truncate">
                            {p.character.role}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(p)}
                    aria-label={t("a11y.deletePersonaNamed", {
                      name: p.meta?.display_name || "",
                    })}
                    className="text-txt-3 hover:text-danger hover:bg-danger/10 rounded-sm p-2 transition-colors shrink-0"
                  >
                    <Icon name="trash" size={14} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modais acessíveis */}
      <ConfirmDialog
        open={!!deleteTarget}
        title={t("manager.deleteConfirm")}
        description={
          <>
            {t("manager.deleteConfirmMessage")}{" "}
            <strong className="text-txt">
              {deleteTarget?.meta?.display_name}
            </strong>
            ?
          </>
        }
        cancelLabel={t("manager.cancel")}
        confirmLabel={t("manager.delete")}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={doDelete}
      />

      <ConfirmDialog
        open={confirmDeleteAll}
        title={t("manager.deleteAllConfirm")}
        description={t("manager.deleteAllMessage", {
          count: String(personas.length),
        })}
        cancelLabel={t("manager.cancel")}
        confirmLabel={t("manager.deleteAll")}
        onCancel={() => setConfirmDeleteAll(false)}
        onConfirm={doDeleteAll}
      />
    </section>
  );
});
