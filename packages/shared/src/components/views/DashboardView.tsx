/**
 * @module DashboardView
 * @description Workspace principal all-in-one do PBL — intuitivo, acessível e zero-lag.
 *
 * Melhorias de UX & Acessibilidade:
 * - Fluxo guiado em 3 etapas numeradas (1. Personagem → 2. Conteúdo → 3. Resultado)
 * - Busca por nome, universo e tags + chips rápidos de filtro visíveis
 * - Botão "Usar exemplo" para testar em 1 clique + aviso claro quando o botão principal está desabilitado
 * - Guia passo a passo no Modo Manual com botão "Copiar pedido pronto" e atalhos para ChatGPT/Gemini/Claude
 * - Menu "Baixar" descritivo (PDF para impressão, Word editável, Página Web, Markdown)
 * - Labels vinculados via `htmlFor`/`id` e controles com texto visível (não apenas ícones)
 */

import {
  memo,
  useState,
  useMemo,
  useEffect,
  useRef,
  useId,
  useDeferredValue,
} from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  getSubjects,
  getOutputFormats,
  type Persona,
  type Settings,
} from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import Select from "@pbl/shared/components/Select";
import ExportMenu from "@pbl/shared/components/ExportMenu";
import PersonaAvatar from "@pbl/shared/components/PersonaAvatar";
import { toast } from "@pbl/shared/components/Toast";
import { cleanExportText } from "@pbl/shared/export";
import { useI18n } from "@pbl/shared/i18n";

marked.setOptions({ breaks: true, gfm: true });

const AI_CHAT_LINKS = [
  { name: "ChatGPT", url: "https://chatgpt.com/" },
  { name: "Gemini", url: "https://gemini.google.com/" },
  { name: "Claude", url: "https://claude.ai/" },
];

/** Normaliza dificuldade legada (simple/moderate/advanced) para as chaves do seletor */
function normalizeDifficultyForSelect(difficulty: string): string {
  if (difficulty === "simple") return "fundamental";
  if (difficulty === "moderate") return "medio";
  if (difficulty === "advanced") return "avancado";
  return difficulty || "fundamental";
}

/* ─── Props ─── */

interface Props {
  personas: Persona[];
  selectedPersona: Persona | null;
  favorites: Set<string>;
  content: string;
  subject: string;
  difficulty: string;
  result: string;
  generating: boolean;
  settings: Settings;
  avatarBase?: string;
  loadingPersonas?: boolean;
  onSelectPersona: (p: Persona) => void;
  onToggleFavorite: (id: string) => void;
  onContentChange: (c: string) => void;
  onSubjectChange: (s: string) => void;
  onDifficultyChange: (d: string) => void;
  onSettingsChange?: (partial: Partial<Settings>) => void;
  onGenerate: () => void;
  onCancelGenerate?: () => void;
  onSaveHistory: () => void;
  onExport?: (format: string) => void;
  onImportFile?: () => void;
  resultSaved?: boolean;
}

function parseAgeRange(range: string): { min: number; max: number } | null {
  const match = range.match(/^(\d+)\s*-\s*(\d+)$/);
  if (!match) {
    const single = parseInt(range, 10);
    return isNaN(single) ? null : { min: single, max: single };
  }
  return { min: parseInt(match[1], 10), max: parseInt(match[2], 10) };
}

function rangesOverlap(
  a: { min: number; max: number },
  b: { min: number; max: number },
): boolean {
  return a.min <= b.max && b.min <= a.max;
}

/* ─── Memoized Persona Tile ─── */

interface PersonaTileProps {
  persona: Persona;
  selected: boolean;
  isFav: boolean;
  avatarBase?: string;
  onSelect: (p: Persona) => void;
}

const PersonaTile = memo(function PersonaTile({
  persona,
  selected,
  isFav,
  avatarBase,
  onSelect,
}: PersonaTileProps) {
  const parts = (persona.meta.display_name || "").split(" ");
  const firstName = parts[0] || "";
  const restName = parts.slice(1).join(" ");

  return (
    <button
      type="button"
      onClick={() => onSelect(persona)}
      title={persona.meta.display_name}
      aria-pressed={selected}
      className={`pbl-cv-tile group relative flex flex-col items-center gap-1.5 p-2 rounded-sm border text-center transition-colors min-w-0 ${
        selected
          ? "bg-bg-3 border-accent"
          : "bg-bg/40 border-transparent hover:bg-bg-3/70 hover:border-border"
      }`}
    >
      {isFav && (
        <div className="absolute top-1.5 right-1.5 text-gold">
          <Icon name="star" size={11} fill />
        </div>
      )}
      <div className="relative">
        <div className="rounded-full overflow-hidden ring-1 ring-border">
          <div className="transition-transform duration-300 ease-out group-hover:scale-[1.03]">
            <PersonaAvatar persona={persona} size={54} base={avatarBase} />
          </div>
        </div>
        {selected && (
          <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 bg-accent text-accent-ink rounded-full flex items-center justify-center border-2 border-bg-2">
            <Icon name="check" size={11} />
          </div>
        )}
      </div>
      <div className="w-full min-w-0 leading-tight">
        <span
          className={`block text-[12px] truncate ${
            selected
              ? "text-txt font-medium"
              : "text-txt-2 group-hover:text-txt"
          }`}
        >
          {firstName}
        </span>
        {restName && (
          <span className="block text-[11px] text-txt-3 truncate mt-0.5">
            {restName}
          </span>
        )}
      </div>
    </button>
  );
});

/* ─── Isolated Persona Selector Panel ─── */

type FilterId =
  | "all"
  | "fictional"
  | "real"
  | "favorites"
  | "6-10"
  | "11-14"
  | "15+";

interface PersonaSelectorPanelProps {
  panelRef: React.RefObject<HTMLDivElement | null>;
  personas: Persona[];
  selectedPersona: Persona | null;
  favorites: Set<string>;
  avatarBase?: string;
  loadingPersonas?: boolean;
  onSelectPersona: (p: Persona) => void;
  onToggleFavorite: (id: string) => void;
}

const PersonaSelectorPanel = memo(function PersonaSelectorPanel({
  panelRef,
  personas,
  selectedPersona,
  favorites,
  avatarBase,
  loadingPersonas = false,
  onSelectPersona,
  onToggleFavorite,
}: PersonaSelectorPanelProps) {
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [filter, setFilter] = useState<FilterId>("all");

  const filterRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();

  useEffect(() => {
    if (!filterMenuOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setFilterMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFilterMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [filterMenuOpen]);

  const filtered = useMemo(() => {
    const AGE_FILTERS: Record<string, { min: number; max: number }> = {
      "6-10": { min: 6, max: 10 },
      "11-14": { min: 11, max: 14 },
      "15+": { min: 15, max: 99 },
    };

    const q = deferredSearch.trim().toLowerCase();

    return personas
      .filter((p) => {
        if (q) {
          const name = (p.meta?.display_name || "").toLowerCase();
          const univ = (p.character?.universe || "").toLowerCase();
          const tags = (p.meta?.tags || []).join(" ").toLowerCase();
          if (!name.includes(q) && !univ.includes(q) && !tags.includes(q)) {
            return false;
          }
        }

        if (filter === "fictional") return p.meta?.category === "fictional";
        if (filter === "real") return p.meta?.category === "real";
        if (filter === "favorites") return favorites.has(p.meta?.id);

        const ageFilter = AGE_FILTERS[filter];
        if (ageFilter) {
          const personaRange = parseAgeRange(p.meta?.target_age_range || "");
          return personaRange ? rangesOverlap(personaRange, ageFilter) : false;
        }
        return true;
      })
      .sort((a, b) => {
        const aFav = favorites.has(a.meta?.id) ? 0 : 1;
        const bFav = favorites.has(b.meta?.id) ? 0 : 1;
        if (aFav !== bFav) return aFav - bFav;
        return (a.meta?.display_name || "").localeCompare(
          b.meta?.display_name || "",
        );
      });
  }, [personas, deferredSearch, favorites, filter]);

  const QUICK_CHIPS = useMemo(
    () => [
      { id: "all" as const, label: t("dashboard.filterAll") },
      { id: "favorites" as const, label: t("dashboard.filterFavorites") },
      { id: "fictional" as const, label: t("dashboard.filterFictional") },
      { id: "real" as const, label: t("dashboard.filterReal") },
    ],
    [t],
  );

  const AGE_MENU = useMemo(
    () => [
      { id: "all" as const, label: t("dashboard.filterAll") },
      { id: "6-10" as const, label: `${t("dashboard.filterAge")} 6-10` },
      { id: "11-14" as const, label: `${t("dashboard.filterAge")} 11-14` },
      { id: "15+" as const, label: `${t("dashboard.filterAge")} 15+` },
    ],
    [t],
  );

  const isAgeFilter = filter === "6-10" || filter === "11-14" || filter === "15+";

  return (
    <div
      ref={panelRef}
      className="bg-bg-2 border border-border rounded p-3.5 sm:p-4 lg:p-5 lg:h-[calc(100dvh-3.5rem)] lg:overflow-hidden flex flex-col min-w-0"
    >
      <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
        <h2 className="text-[14px] font-semibold text-txt tracking-[-0.01em] truncate">
          {t("dashboard.personaSelector")}
        </h2>
        <span className="text-[12px] font-mono text-txt-3 tabular-nums shrink-0">
          {t("dashboard.personaCount", { count: String(filtered.length) })}
        </span>
      </div>

      {/* Search + Age filter menu */}
      <div className="flex items-center gap-2 mb-2.5 min-w-0 shrink-0">
        <div className="relative flex-1 min-w-0">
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
            className="pbl-field w-full h-10 sm:h-9 bg-bg border border-border rounded-sm text-txt placeholder:text-txt-3 text-[13px] pl-9 pr-8"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label={t("a11y.clearSearch")}
              className="absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-sm text-txt-3 hover:text-txt hover:bg-bg-3 transition-colors"
            >
              <Icon name="x" size={12} />
            </button>
          )}
        </div>

        <div className="relative shrink-0" ref={filterRef}>
          <button
            type="button"
            onClick={() => setFilterMenuOpen(!filterMenuOpen)}
            className={`h-10 sm:h-9 px-2.5 rounded-sm border inline-flex items-center gap-1.5 text-[12px] transition-colors ${
              isAgeFilter
                ? "bg-bg-3 border-accent text-accent font-medium"
                : "bg-bg border-border text-txt-2 hover:border-border-strong hover:text-txt"
            }`}
            title={t("dashboard.filters")}
            aria-label={t("a11y.openFilters")}
            aria-expanded={filterMenuOpen}
          >
            <Icon name="sliders" size={14} />
            <span className="hidden sm:inline">
              {isAgeFilter ? filter : t("dashboard.filterAge")}
            </span>
          </button>
          {filterMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 bg-bg-2 border border-border-strong rounded-sm shadow-[0_12px_32px_rgba(0,0,0,0.32)] z-50 p-1 min-w-[168px] pbl-popover-in">
              {AGE_MENU.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFilter(f.id);
                    setFilterMenuOpen(false);
                  }}
                  className={`w-full text-left text-[12px] px-2.5 py-2 rounded-[6px] transition-colors flex items-center justify-between ${
                    filter === f.id
                      ? "bg-bg-3 text-txt font-medium"
                      : "text-txt-2 hover:bg-bg-3/60 hover:text-txt"
                  }`}
                >
                  <span>{f.label}</span>
                  {filter === f.id && (
                    <Icon name="check" size={12} className="text-accent" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Quick filter chips */}
      <div className="flex items-center gap-1.5 flex-wrap mb-3 shrink-0">
        {QUICK_CHIPS.map((chip) => {
          const active = filter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              onClick={() => setFilter(chip.id)}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-sm text-[12px] border transition-colors ${
                active
                  ? "bg-bg-3 border-accent text-txt font-medium"
                  : "bg-bg border-border text-txt-2 hover:text-txt hover:border-border-strong"
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Fluid Grid */}
      <div className="min-h-44 max-h-[42dvh] lg:max-h-none lg:flex-1 lg:min-h-0 overflow-y-auto overscroll-contain pr-1">
        {loadingPersonas && personas.length === 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="flex flex-col items-center gap-2 p-2.5 rounded-sm bg-bg/50 border border-border/50 animate-pulse"
              >
                <div className="w-[54px] h-[54px] rounded-full bg-bg-3" />
                <div className="h-2.5 w-14 rounded bg-bg-3" />
              </div>
            ))}
          </div>
        ) : personas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
            <div className="w-11 h-11 rounded-sm bg-bg-3 border border-border flex items-center justify-center text-txt-3">
              <Icon name="user" size={20} />
            </div>
            <p className="text-[13px] text-txt font-medium">
              {t("dashboard.noPersonas")}
            </p>
            <p className="text-[12px] text-txt-3 max-w-xs leading-relaxed">
              {t("dashboard.noPersonasHint")}
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center gap-2">
            <p className="text-[13px] text-txt-2">{t("personas.noResults")}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(84px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-2">
            {filtered.map((p) => (
              <PersonaTile
                key={p.meta.id}
                persona={p}
                selected={selectedPersona?.meta?.id === p.meta?.id}
                isFav={favorites.has(p.meta?.id)}
                avatarBase={avatarBase}
                onSelect={onSelectPersona}
              />
            ))}
          </div>
        )}
      </div>

      {/* Selected Persona Details */}
      {selectedPersona && (
        <div className="mt-3 pt-3 border-t border-border shrink-0">
          <div className="flex items-center gap-3">
            <div className="rounded-full overflow-hidden ring-1 ring-border shrink-0">
              <PersonaAvatar
                key={selectedPersona.meta.id}
                persona={selectedPersona}
                size={detailsOpen ? 56 : 40}
                base={avatarBase}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[14px] sm:text-[15px] font-semibold text-txt tracking-[-0.01em] truncate">
                {selectedPersona.meta.display_name}
              </div>
              <div className="text-[12px] text-gold truncate">
                {selectedPersona.character.universe}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onToggleFavorite(selectedPersona.meta.id)}
                aria-label={
                  favorites.has(selectedPersona.meta.id)
                    ? t("a11y.removeFavorite")
                    : t("a11y.addFavorite")
                }
                className={`w-9 h-9 sm:w-8 sm:h-8 rounded-sm border border-border flex items-center justify-center transition-colors ${
                  favorites.has(selectedPersona.meta.id)
                    ? "bg-bg-3 text-gold border-gold/40"
                    : "bg-bg text-txt-3 hover:text-gold hover:border-border-strong"
                }`}
              >
                <Icon
                  name="star"
                  size={14}
                  fill={favorites.has(selectedPersona.meta.id)}
                />
              </button>
              <button
                type="button"
                onClick={() => setDetailsOpen((v) => !v)}
                aria-label={
                  detailsOpen
                    ? t("a11y.collapsePersonaDetails")
                    : t("a11y.expandPersonaDetails")
                }
                className="w-9 h-9 sm:w-8 sm:h-8 rounded-sm border border-border bg-bg text-txt-3 hover:text-txt hover:border-border-strong flex items-center justify-center transition-colors"
              >
                <Icon
                  name={detailsOpen ? "chevron-down" : "chevron-up"}
                  size={14}
                />
              </button>
            </div>
          </div>

          {detailsOpen && (
            <div className="mt-2.5 space-y-2 max-h-[190px] overflow-y-auto pr-0.5">
              {(selectedPersona.meta.tags || []).length > 0 && (
                <div className="flex gap-1.5 flex-wrap">
                  {(selectedPersona.meta.tags || []).slice(0, 4).map((tag) => (
                    <span
                      key={tag}
                      className="bg-bg-3 border border-border text-txt-2 text-[11px] px-2 py-0.5 rounded-sm"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <div className="bg-bg rounded-sm border border-border p-3 space-y-2">
                <p className="text-[12px] text-txt-2 leading-relaxed line-clamp-2">
                  {selectedPersona.character.role}
                </p>
                {selectedPersona.prompts?.greeting && (
                  <p className="text-[12px] text-txt-3 italic leading-relaxed border-l-2 border-accent pl-2.5 line-clamp-2">
                    “{selectedPersona.prompts.greeting}”
                  </p>
                )}
                <div className="flex items-center flex-wrap gap-x-4 gap-y-1 pt-1.5 border-t border-border/70 text-[12px]">
                  <div className="flex items-center gap-1.5">
                    <span className="text-txt-3">
                      {t("dashboard.category")}:
                    </span>
                    <span className="text-txt font-medium">
                      {selectedPersona.meta?.category === "fictional"
                        ? t("dashboard.categoryFictional")
                        : t("dashboard.categoryReal")}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-txt-3">{t("dashboard.age")}:</span>
                    <span className="text-txt font-mono tabular-nums">
                      {selectedPersona.meta?.target_age_range || "-"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

/* ─── Main Component ─── */

export default memo(function DashboardView({
  personas,
  selectedPersona,
  favorites,
  content,
  subject,
  difficulty,
  result,
  generating,
  settings,
  avatarBase,
  loadingPersonas,
  onSelectPersona,
  onToggleFavorite,
  onContentChange,
  onSubjectChange,
  onDifficultyChange,
  onSettingsChange,
  onGenerate,
  onCancelGenerate,
  onSaveHistory,
  onExport,
  onImportFile,
  resultSaved,
}: Props) {
  const [copied, setCopied] = useState(false);
  const [resultViewMode, setResultViewMode] = useState<"preview" | "raw">(
    "preview",
  );
  const [resultExpanded, setResultExpanded] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const subjectId = useId();
  const difficultyId = useId();
  const formatId = useId();
  const contentId = useId();

  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const personasPanelRef = useRef<HTMLDivElement>(null);
  const editorPanelRef = useRef<HTMLDivElement>(null);
  const resultPanelRef = useRef<HTMLDivElement>(null);
  const { t } = useI18n();

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!generating) {
      setElapsedSeconds(0);
      return;
    }
    setElapsedSeconds(0);
    const id = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [generating]);

  const subjectOptions = useMemo(
    () => [
      { value: "", label: t("dashboard.selectSubject") },
      ...Object.entries(getSubjects(t)).map(([k, v]) => ({
        value: k,
        label: v,
      })),
    ],
    [t],
  );

  const difficultyOptions = useMemo(
    () => [
      {
        value: "fundamental",
        label: t("constants.difficultyLevels.fundamental"),
      },
      { value: "medio", label: t("constants.difficultyLevels.medio") },
      { value: "avancado", label: t("constants.difficultyLevels.avancado") },
    ],
    [t],
  );

  const formatOptions = useMemo(
    () =>
      Object.entries(getOutputFormats(t)).map(([k, v]) => ({
        value: k,
        label: v,
      })),
    [t],
  );

  const renderedResultHtml = useMemo(() => {
    if (!result) return "";
    try {
      const cleaned = cleanExportText(result);
      const rawHtml = marked.parse(cleaned) as string;
      return DOMPurify.sanitize(rawHtml);
    } catch {
      return "";
    }
  }, [result]);

  function copyResult() {
    const onSuccess = () => {
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    };

    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(result).then(onSuccess).catch(() => {
        try {
          const el = document.createElement("textarea");
          el.value = result;
          el.style.position = "fixed";
          el.style.opacity = "0";
          document.body.appendChild(el);
          el.select();
          document.execCommand("copy");
          document.body.removeChild(el);
          onSuccess();
        } catch {
          toast(t("dashboard.copyFailed"), "error");
        }
      });
    } else {
      toast(t("dashboard.copyFailed"), "error");
    }
  }

  function handleSave() {
    if (resultSaved) return;
    onSaveHistory();
  }

  function handleTryExample() {
    if (!subject) onSubjectChange("math");
    onContentChange(t("dashboard.sampleContent"));
  }

  function scrollToRef(ref: React.RefObject<HTMLDivElement | null>) {
    ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const canGenerate = !!selectedPersona && !!content && !generating;
  const isManual = settings.mode === "manual";
  const selectDifficulty = normalizeDifficultyForSelect(difficulty);

  const disabledHint = !selectedPersona
    ? t("dashboard.missingPersona")
    : !content
      ? t("dashboard.missingContent")
      : "";

  return (
    <section className="lg:h-full min-w-0 pb-4 lg:pb-0">
      {/* Quick jump bar on mobile / tablet (< lg) */}
      <div className="lg:hidden flex items-center justify-between gap-2 mb-3 bg-bg-2 border border-border rounded-sm p-1.5">
        <div className="flex items-center gap-1 flex-1 min-w-0">
          <button
            type="button"
            onClick={() => scrollToRef(personasPanelRef)}
            className="flex-1 h-9 px-2 rounded-[6px] text-[12px] font-medium text-txt-2 hover:text-txt hover:bg-bg-3 transition-colors truncate"
          >
            {selectedPersona
              ? selectedPersona.meta.display_name
              : t("dashboard.personaSelector")}
          </button>
          <button
            type="button"
            onClick={() => scrollToRef(editorPanelRef)}
            className="h-9 px-2.5 rounded-[6px] text-[12px] font-medium text-txt-2 hover:text-txt hover:bg-bg-3 transition-colors shrink-0"
          >
            {t("dashboard.contentTabShort")}
          </button>
          <button
            type="button"
            onClick={() => scrollToRef(resultPanelRef)}
            className={`h-9 px-2.5 rounded-[6px] text-[12px] font-medium transition-colors shrink-0 ${
              result
                ? "text-accent bg-bg-3"
                : "text-txt-3 hover:text-txt hover:bg-bg-3"
            }`}
          >
            {t("dashboard.result")}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(300px,0.92fr)_minmax(0,1.18fr)] gap-4 lg:gap-5 lg:h-full min-w-0">
        {/* ── 1. Persona Selector Panel ── */}
        <PersonaSelectorPanel
          panelRef={personasPanelRef}
          personas={personas}
          selectedPersona={selectedPersona}
          favorites={favorites}
          avatarBase={avatarBase}
          loadingPersonas={loadingPersonas}
          onSelectPersona={onSelectPersona}
          onToggleFavorite={onToggleFavorite}
        />

        {/* ── 2. Content Input & 3. Output Panel ── */}
        <div
          ref={editorPanelRef}
          className="bg-bg-2 border border-border rounded p-3.5 sm:p-4 lg:p-5 flex flex-col lg:h-[calc(100dvh-3.5rem)] lg:overflow-y-auto min-w-0"
        >
          {!resultExpanded && (
            <>
              <div className="flex items-center justify-between gap-2 mb-3 flex-wrap shrink-0">
                <h2 className="text-[14px] font-semibold text-txt tracking-[-0.01em] truncate">
                  {t("dashboard.contentInput")}
                </h2>
                <span className="text-[12px] font-mono text-txt-2 flex items-center gap-1.5 max-w-full truncate">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      settings.mode === "offline"
                        ? "bg-ok"
                        : settings.mode === "online"
                          ? "bg-accent"
                          : "bg-gold"
                    }`}
                  />
                  <span className="truncate">
                    {settings.mode === "offline"
                      ? t("dashboard.aiModeOllama", {
                          model: settings.ollamaModel || "-",
                        })
                      : settings.mode === "online"
                        ? t("dashboard.aiModeOnline", {
                            provider: settings.provider || "Cloud",
                            model: settings.model || "-",
                          })
                        : t("dashboard.aiModeManual")}
                  </span>
                </span>
              </div>

              {/* Controls row — Subject, Level, Format */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-3 shrink-0">
                <div className="flex flex-col gap-1 min-w-0">
                  <label
                    htmlFor={subjectId}
                    className="text-[12px] text-txt-2 font-medium truncate"
                  >
                    {t("dashboard.subject")}
                  </label>
                  <Select
                    id={subjectId}
                    size="sm"
                    value={subject}
                    ariaLabel={t("dashboard.subject")}
                    onChange={onSubjectChange}
                    options={subjectOptions}
                  />
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <label
                    htmlFor={difficultyId}
                    className="text-[12px] text-txt-2 font-medium truncate"
                  >
                    {t("dashboard.difficulty")}
                  </label>
                  <Select
                    id={difficultyId}
                    size="sm"
                    value={selectDifficulty}
                    ariaLabel={t("dashboard.difficulty")}
                    onChange={onDifficultyChange}
                    options={difficultyOptions}
                  />
                </div>

                <div className="flex flex-col gap-1 min-w-0">
                  <label
                    htmlFor={formatId}
                    className="text-[12px] text-txt-2 font-medium truncate"
                  >
                    {t("dashboard.outputFormat")}
                  </label>
                  <Select
                    id={formatId}
                    size="sm"
                    value={settings.outputFormat}
                    ariaLabel={t("dashboard.outputFormat")}
                    onChange={(v) => onSettingsChange?.({ outputFormat: v })}
                    options={formatOptions}
                  />
                </div>
              </div>

              {/* Content textarea */}
              <div className="flex flex-col gap-1.5 mb-3 shrink-0 lg:flex-1 lg:min-h-[172px]">
                <div className="flex items-center justify-between gap-2 flex-wrap shrink-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <label
                      htmlFor={contentId}
                      className="text-[12px] text-txt-2 font-medium"
                    >
                      {t("dashboard.contentLabel")}
                    </label>
                    {onImportFile && (
                      <button
                        type="button"
                        onClick={onImportFile}
                        className="inline-flex items-center gap-1 text-[12px] text-accent hover:text-accent-2 transition-colors font-medium px-2 py-0.5 rounded-sm bg-bg border border-border hover:border-border-strong"
                        title={t("content.importFileTooltip")}
                      >
                        <Icon name="upload" size={12} />
                        {t("dashboard.importFile")}
                      </button>
                    )}
                    {!content && (
                      <button
                        type="button"
                        onClick={handleTryExample}
                        className="inline-flex items-center gap-1 text-[12px] text-txt-2 hover:text-txt transition-colors px-2 py-0.5 rounded-sm bg-bg border border-border hover:border-border-strong"
                      >
                        {t("dashboard.tryExample")}
                      </button>
                    )}
                  </div>
                  {content.length > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-[12px] font-mono text-txt-3 tabular-nums">
                        {content.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => onContentChange("")}
                        className="text-[12px] text-txt-3 hover:text-txt transition-colors inline-flex items-center gap-0.5"
                      >
                        <Icon name="x" size={12} />
                        <span>{t("dashboard.clearContent")}</span>
                      </button>
                    </div>
                  )}
                </div>
                <textarea
                  id={contentId}
                  value={content}
                  onChange={(e) => onContentChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      e.key === "Enter" &&
                      canGenerate
                    ) {
                      e.preventDefault();
                      onGenerate();
                    }
                  }}
                  placeholder={t("dashboard.contentPlaceholder")}
                  className="pbl-field w-full h-36 lg:h-auto lg:flex-1 min-h-[84px] bg-bg border border-border rounded-sm text-txt placeholder:text-txt-3 text-[14px] sm:text-[13px] px-3.5 py-2.5 resize-none leading-relaxed"
                />
              </div>

              {/* Adapt button + cancel */}
              <div className="shrink-0 space-y-1.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onGenerate}
                    disabled={!canGenerate}
                    title="Ctrl + Enter"
                    className={`flex-1 h-11 text-[14px] ${
                      canGenerate
                        ? "pbl-btn-primary"
                        : "inline-flex items-center justify-center gap-2 rounded-sm bg-bg-3 text-txt-3 border border-border font-medium cursor-not-allowed"
                    }`}
                  >
                    {generating ? (
                      <>
                        <span className="w-4 h-4 border-2 border-current/30 border-t-current rounded-full animate-spin shrink-0" />
                        <span>{t("dashboard.adapting")}</span>
                        {elapsedSeconds > 0 && (
                          <span className="font-mono text-[12px] opacity-80 tabular-nums">
                            {elapsedSeconds}s
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <span>{t("dashboard.adaptButton")}</span>
                        <Icon name="arrow-right" size={15} />
                        {canGenerate && (
                          <kbd className="hidden sm:inline-block ml-1 text-[11px] font-mono px-1.5 py-0.5 rounded bg-black/15 text-current/80">
                            Ctrl↵
                          </kbd>
                        )}
                      </>
                    )}
                  </button>
                  {generating && onCancelGenerate && (
                    <button
                      type="button"
                      onClick={onCancelGenerate}
                      className="pbl-btn-danger h-11 px-3.5 text-[13px] shrink-0"
                    >
                      <Icon name="x" size={14} />
                      <span>{t("history.cancel")}</span>
                    </button>
                  )}
                </div>

                {!canGenerate && !generating && disabledHint && (
                  <p className="text-[12px] text-txt-3">{disabledHint}</p>
                )}
              </div>
            </>
          )}

          {/* ── 3. Result Output ── */}
          <div
            ref={resultPanelRef}
            className={`${
              resultExpanded
                ? "flex-1 flex flex-col min-h-[320px]"
                : "mt-4 pt-3.5 border-t border-border shrink-0 lg:shrink lg:flex-[1.15] flex flex-col min-h-[200px]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-semibold text-txt">
                  {t("dashboard.result")}
                </span>
                {result && !isManual && (
                  <div className="inline-flex items-center bg-bg border border-border rounded-sm p-0.5">
                    <button
                      type="button"
                      onClick={() => setResultViewMode("preview")}
                      className={`px-2 py-1 sm:py-0.5 text-[12px] rounded-[6px] transition-colors inline-flex items-center gap-1 ${
                        resultViewMode === "preview"
                          ? "bg-bg-3 text-txt font-medium"
                          : "text-txt-3 hover:text-txt-2"
                      }`}
                    >
                      <Icon name="eye" size={12} />
                      <span>{t("dashboard.previewLabel")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setResultViewMode("raw")}
                      className={`px-2 py-1 sm:py-0.5 text-[12px] rounded-[6px] transition-colors inline-flex items-center gap-1 ${
                        resultViewMode === "raw"
                          ? "bg-bg-3 text-txt font-medium"
                          : "text-txt-3 hover:text-txt-2"
                      }`}
                    >
                      <Icon name="code" size={12} />
                      <span>{t("dashboard.rawLabel")}</span>
                    </button>
                  </div>
                )}
              </div>

              {result && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onExport && !isManual && (
                    <ExportMenu onExport={onExport} compact />
                  )}
                  <button
                    type="button"
                    onClick={copyResult}
                    className="text-[12px] text-txt-2 bg-bg border border-border rounded-sm px-2.5 py-1.5 sm:py-1 hover:border-border-strong hover:text-txt transition-colors inline-flex items-center gap-1"
                  >
                    <Icon name={copied ? "check" : "copy"} size={12} />
                    <span>
                      {copied ? t("dashboard.copied") : t("dashboard.copy")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={resultSaved}
                    className={`text-[12px] border rounded-sm px-2.5 py-1.5 sm:py-1 inline-flex items-center gap-1 transition-colors ${
                      resultSaved
                        ? "text-ok border-ok/30 bg-ok/10 cursor-default"
                        : "text-txt-2 bg-bg border-border hover:border-border-strong hover:text-txt"
                    }`}
                  >
                    <Icon name={resultSaved ? "check" : "save"} size={12} />
                    <span>
                      {resultSaved ? t("dashboard.saved") : t("dashboard.save")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultExpanded((v) => !v)}
                    className="text-[12px] text-txt-2 bg-bg border border-border rounded-sm px-2 py-1.5 sm:py-1 hover:border-border-strong hover:text-txt transition-colors inline-flex items-center gap-1"
                  >
                    <Icon
                      name={resultExpanded ? "minimize" : "maximize"}
                      size={12}
                    />
                    <span className="hidden sm:inline">
                      {resultExpanded
                        ? t("dashboard.restoreLabel")
                        : t("dashboard.expandLabel")}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Guided banner in Manual Mode when result is ready */}
            {result && isManual && (
              <div className="mb-2.5 p-3 rounded-sm bg-bg border border-accent/40 flex flex-col gap-2">
                <p className="text-[12px] text-txt leading-relaxed">
                  {t("dashboard.manualResultGuide")}
                </p>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={copyResult}
                    className="pbl-btn-primary text-[12px] px-3 py-1.5"
                  >
                    <Icon name={copied ? "check" : "copy"} size={13} />
                    <span>
                      {copied
                        ? t("dashboard.copied")
                        : t("dashboard.copyPrompt")}
                    </span>
                  </button>
                  <div className="flex items-center gap-1.5 flex-wrap text-[12px]">
                    <span className="text-txt-3">{t("dashboard.openIn")}</span>
                    {AI_CHAT_LINKS.map((chat) => (
                      <a
                        key={chat.name}
                        href={chat.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-sm bg-bg-2 border border-border text-txt-2 hover:text-txt hover:border-border-strong transition-colors"
                      >
                        <span>{chat.name}</span>
                        <Icon name="external-link" size={11} />
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="bg-bg border border-border rounded-sm px-4 py-3 overflow-y-auto overscroll-contain min-h-[140px] max-h-[55dvh] lg:max-h-none lg:flex-1 min-w-0 break-words">
              {result ? (
                !isManual && resultViewMode === "preview" && renderedResultHtml ? (
                  <div
                    className="prose text-[13px] max-w-none"
                    dangerouslySetInnerHTML={{ __html: renderedResultHtml }}
                  />
                ) : (
                  <pre className="font-mono text-[12px] text-txt leading-relaxed whitespace-pre-wrap break-words m-0">
                    {result}
                  </pre>
                )
              ) : isManual ? (
                <div className="space-y-1.5">
                  <p className="text-[13px] font-medium text-txt">
                    {t("dashboard.manualBannerTitle")}
                  </p>
                  <p className="text-[13px] text-txt-2 leading-relaxed">
                    {t("dashboard.manualBannerDesc")}
                  </p>
                </div>
              ) : (
                <p className="text-[13px] text-txt-3 leading-relaxed">
                  {t("dashboard.resultPlaceholder")}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
