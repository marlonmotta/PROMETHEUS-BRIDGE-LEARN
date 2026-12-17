/**
 * @module ModelPicker
 * @description Seletor pesquisável de modelos de IA com metadados (Visão/OCR,
 * janela de contexto, preço/gratuito, tamanho local) e entrada manual de ID.
 *
 * Renderiza o popover via Portal em `document.body` (como `Select.tsx`),
 * com flip automático, navegação por teclado e suporte aos temas escuro/claro.
 */

import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";
import {
  formatContextWindow,
  formatModelSize,
  formatPricing,
  type ProviderModel,
} from "../models";
import { useI18n } from "../i18n";

interface Props {
  id?: string;
  value: string;
  models: ProviderModel[];
  onChange: (modelId: string) => void;
  placeholder?: string;
  customInputPlaceholder?: string;
  ariaLabel?: string;
  className?: string;
  loading?: boolean;
  disabled?: boolean;
}

interface PopoverPos {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
}

const INPUT_CLASS =
  "pbl-field h-10 bg-bg border border-border rounded-sm text-txt placeholder:text-txt-3 text-[13px] px-3.5";

export default memo(function ModelPicker({
  id,
  value,
  models,
  onChange,
  placeholder,
  customInputPlaceholder,
  ariaLabel,
  className = "",
  loading = false,
  disabled = false,
}: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [visionOnly, setVisionOnly] = useState(false);
  const [freeOnly, setFreeOnly] = useState(false);
  const [showSnapshots, setShowSnapshots] = useState(false);
  const [manualMode, setManualMode] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [pos, setPos] = useState<PopoverPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();

  const selectedModel = useMemo(
    () => models.find((m) => m.id === value) ?? null,
    [models, value],
  );

  // Se o valor atual não pertence à lista (e não está vazio), exibe o input manual para edição rápida
  const isCustomValue = Boolean(value) && !selectedModel;
  const showManualInput = manualMode || isCustomValue;

  const snapshotCount = useMemo(
    () => models.filter((m) => m.isSnapshot).length,
    [models],
  );
  const hasVisionModels = useMemo(
    () => models.some((m) => m.supportsVision),
    [models],
  );
  const hasFreeModels = useMemo(
    () => models.some((m) => m.isFree),
    [models],
  );

  const filteredModels = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (!showSnapshots && m.isSnapshot && !q) return false;
      if (visionOnly && !m.supportsVision) return false;
      if (freeOnly && !m.isFree) return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        (q === "free" && Boolean(m.isFree)) ||
        ((q === "vision" || q === "visao" || q === "visão" || q === "ocr") &&
          Boolean(m.supportsVision))
      );
    });
  }, [models, query, showSnapshots, visionOnly, freeOnly]);

  const { recommended, others, flatOrder } = useMemo(() => {
    const q = query.trim();
    if (q) {
      return { recommended: [] as ProviderModel[], others: filteredModels, flatOrder: filteredModels };
    }
    const rec = filteredModels.filter((m) => m.recommended);
    const rest = filteredModels.filter((m) => !m.recommended);
    return { recommended: rec, others: rest, flatOrder: [...rec, ...rest] };
  }, [filteredModels, query]);

  const trimmedQuery = query.trim();
  const exactQueryExists = useMemo(
    () =>
      Boolean(trimmedQuery) &&
      models.some((m) => m.id.toLowerCase() === trimmedQuery.toLowerCase()),
    [models, trimmedQuery],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const desiredMax = 380;
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;

    const spaceBelow = Math.max(0, viewportH - rect.bottom - gap - 12);
    const spaceAbove = Math.max(0, rect.top - gap - 12);
    const openUpward = spaceBelow < 220 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      180,
      Math.min(desiredMax, openUpward ? spaceAbove : spaceBelow),
    );

    const desiredWidth = Math.max(rect.width, 340);
    const width = Math.min(desiredWidth, viewportW - 16);
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
    const top = openUpward ? rect.top - gap : rect.bottom + gap;

    setPos({ top, left, width, openUpward, maxHeight });
  }, []);

  const openMenu = useCallback(() => {
    if (disabled) return;
    updatePosition();
    setQuery("");
    setHighlightedIndex(0);
    setOpen(true);
  }, [disabled, updatePosition]);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setHighlightedIndex(-1);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const selectModel = useCallback(
    (modelId: string) => {
      setManualMode(false);
      onChange(modelId);
      closeMenu(true);
    },
    [closeMenu, onChange],
  );

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    }

    function handleResizeOrScroll(e: Event) {
      if (e.type === "scroll" && popoverRef.current?.contains(e.target as Node)) {
        return;
      }
      updatePosition();
    }

    document.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("resize", handleResizeOrScroll);
    window.addEventListener("scroll", handleResizeOrScroll, true);

    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("resize", handleResizeOrScroll);
      window.removeEventListener("scroll", handleResizeOrScroll, true);
    };
  }, [open, closeMenu, updatePosition]);

  // Mantém o índice destacado dentro dos limites quando o filtro muda
  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(flatOrder.length > 0 ? 0 : -1);
  }, [open, flatOrder.length]);

  useEffect(() => {
    if (!open || highlightedIndex < 0 || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-model-idx="${highlightedIndex}"]`,
    );
    el?.scrollIntoView?.({ block: "nearest" });
  }, [open, highlightedIndex]);

  function handlePopoverKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (flatOrder.length === 0) return;
      setHighlightedIndex((prev) => (prev + 1) % flatOrder.length);
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (flatOrder.length === 0) return;
      setHighlightedIndex((prev) =>
        prev <= 0 ? flatOrder.length - 1 : prev - 1,
      );
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (highlightedIndex >= 0 && flatOrder[highlightedIndex]) {
        selectModel(flatOrder[highlightedIndex].id);
      } else if (trimmedQuery) {
        selectModel(trimmedQuery);
      }
    }
  }

  function renderOption(model: ProviderModel, flatIdx: number) {
    const isSelected = model.id === value;
    const isHighlighted = flatIdx === highlightedIndex;
    const ctx = formatContextWindow(model.contextWindow);
    const size = formatModelSize(model.sizeBytes);
    const price = formatPricing(model.pricing, model.isFree);
    const showIdSubline = model.name !== model.id;

    return (
      <button
        key={model.id}
        type="button"
        role="option"
        aria-selected={isSelected}
        data-model-idx={flatIdx}
        onMouseEnter={() => setHighlightedIndex(flatIdx)}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => selectModel(model.id)}
        className={`w-full text-left flex flex-col gap-1 px-2.5 py-2 rounded-[6px] transition-colors cursor-pointer ${
          isHighlighted
            ? "bg-bg-3 text-txt"
            : isSelected
              ? "bg-bg-3/50 text-txt"
              : "text-txt-2 hover:bg-bg-3/70"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span
            className={`text-[13px] leading-snug truncate ${
              isSelected ? "font-semibold text-txt" : "font-medium text-txt"
            }`}
          >
            {model.name}
          </span>
          {isSelected && (
            <Icon name="check" size={13} className="text-accent shrink-0" />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-txt-3">
          {showIdSubline && (
            <span className="font-mono truncate max-w-[200px]">{model.id}</span>
          )}
          {model.supportsVision && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-bg border border-border text-txt-2">
              <Icon name="eye" size={10} className="text-accent shrink-0" />
              {t("settings.modelsVisionBadge")}
            </span>
          )}
          {ctx && (
            <span className="px-1.5 py-0.5 rounded bg-bg border border-border font-mono tabular-nums text-txt-2">
              {ctx}
            </span>
          )}
          {size && (
            <span className="px-1.5 py-0.5 rounded bg-bg border border-border font-mono tabular-nums text-txt-2">
              {size}
            </span>
          )}
          {price && (
            <span
              className={`px-1.5 py-0.5 rounded border font-mono tabular-nums ${
                model.isFree
                  ? "bg-ok/10 border-ok/30 text-ok"
                  : "bg-bg border-border text-txt-2"
              }`}
            >
              {model.isFree ? t("settings.modelsFreeBadge") : price}
            </span>
          )}
        </div>
      </button>
    );
  }

  const triggerLabel = selectedModel
    ? selectedModel.name
    : value
      ? value
      : placeholder || t("settings.selectModel");
  const isPlaceholder = !selectedModel && !value;

  const popover =
    open && pos ? (
      <div
        ref={popoverRef}
        onKeyDown={handlePopoverKeyDown}
        style={{
          position: "fixed",
          left: pos.left,
          width: pos.width,
          maxHeight: pos.maxHeight,
          top: pos.openUpward ? undefined : pos.top,
          bottom: pos.openUpward ? window.innerHeight - pos.top : undefined,
        }}
        className="z-[100] bg-bg-2 border border-border-strong rounded-sm shadow-[0_12px_32px_rgba(0,0,0,0.38)] flex flex-col overflow-hidden pbl-popover-in"
      >
        {/* Campo de busca */}
        <div className="p-2 border-b border-border space-y-2 shrink-0">
          <div className="relative">
            <Icon
              name="search"
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-txt-3 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("settings.searchModelPlaceholder")}
              aria-label={t("settings.searchModelPlaceholder")}
              className="w-full h-8 pl-8 pr-7 bg-bg border border-border rounded-[6px] text-[12px] text-txt placeholder:text-txt-3 outline-none focus:border-accent"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t("a11y.clearSearch")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center rounded text-txt-3 hover:text-txt"
              >
                <Icon name="x" size={12} />
              </button>
            )}
          </div>

          {/* Filtros rápidos contextuais */}
          {(hasVisionModels || hasFreeModels || snapshotCount > 0) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {hasVisionModels && (
                <button
                  type="button"
                  onClick={() => setVisionOnly((v) => !v)}
                  aria-pressed={visionOnly}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium border transition-colors cursor-pointer ${
                    visionOnly
                      ? "bg-accent/15 border-accent text-accent"
                      : "bg-bg border-border text-txt-2 hover:text-txt"
                  }`}
                >
                  <Icon name="eye" size={11} />
                  {t("settings.modelsVisionFilter")}
                </button>
              )}
              {hasFreeModels && (
                <button
                  type="button"
                  onClick={() => setFreeOnly((v) => !v)}
                  aria-pressed={freeOnly}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium border transition-colors cursor-pointer ${
                    freeOnly
                      ? "bg-ok/15 border-ok text-ok"
                      : "bg-bg border-border text-txt-2 hover:text-txt"
                  }`}
                >
                  {t("settings.modelsFreeFilter")}
                </button>
              )}
              {snapshotCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSnapshots((v) => !v)}
                  aria-pressed={showSnapshots}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] text-[11px] font-medium border transition-colors cursor-pointer ${
                    showSnapshots
                      ? "bg-bg-3 border-border-strong text-txt"
                      : "bg-bg border-border text-txt-3 hover:text-txt-2"
                  }`}
                >
                  {t("settings.modelsShowSnapshots", { count: String(snapshotCount) })}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Lista de modelos */}
        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="flex-1 overflow-y-auto p-1.5 space-y-1"
        >
          {recommended.length > 0 && (
            <div className="space-y-0.5">
              <div className="px-2 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-txt-3">
                {t("settings.modelsRecommended")}
              </div>
              {recommended.map((m, idx) => renderOption(m, idx))}
            </div>
          )}

          {others.length > 0 && (
            <div className="space-y-0.5">
              {recommended.length > 0 && (
                <div className="px-2 pt-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-txt-3 border-t border-border mt-1">
                  {t("settings.modelsAll")}
                </div>
              )}
              {others.map((m, idx) => renderOption(m, recommended.length + idx))}
            </div>
          )}

          {flatOrder.length === 0 && (
            <div className="px-3 py-4 text-center text-[12px] text-txt-3">
              {t("settings.modelsNoMatch")}
            </div>
          )}

          {/* Atalho para usar o texto digitado diretamente como ID */}
          {trimmedQuery && !exactQueryExists && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => selectModel(trimmedQuery)}
              className="w-full text-left flex items-center gap-2 px-2.5 py-2 rounded-[6px] text-[12px] text-accent hover:bg-bg-3 border border-dashed border-accent/40 mt-1 cursor-pointer"
            >
              <Icon name="plus" size={12} className="shrink-0" />
              <span className="truncate font-mono">
                {t("settings.modelsUseCustomId", { id: trimmedQuery })}
              </span>
            </button>
          )}
        </div>

        {/* Rodapé: modo manual explícito */}
        <div className="p-1.5 border-t border-border shrink-0">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setManualMode(true);
              closeMenu(false);
            }}
            className="w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] text-[12px] text-txt-2 hover:text-txt hover:bg-bg-3 transition-colors cursor-pointer"
          >
            <Icon name="code" size={12} className="shrink-0 text-txt-3" />
            <span>{t("settings.modelsCustomOption")}</span>
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div className="flex flex-col gap-2">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openMenu();
          }
        }}
        className={`pbl-field w-full h-10 px-3.5 inline-flex items-center justify-between gap-2 bg-bg border rounded-sm text-[13px] text-left transition-colors ${
          open ? "border-accent" : "border-border hover:border-border-strong"
        } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"} ${className}`}
      >
        <span
          className={`truncate flex items-center gap-2 min-w-0 ${
            isPlaceholder ? "text-txt-2" : "text-txt"
          } ${isCustomValue ? "font-mono text-[12px]" : ""}`}
        >
          <span className="truncate">{triggerLabel}</span>
          {selectedModel?.supportsVision && (
            <Icon
              name="eye"
              size={12}
              className="text-accent shrink-0"
            />
          )}
        </span>
        <span className="inline-flex items-center gap-1.5 shrink-0">
          {loading && (
            <Icon
              name="refresh"
              size={13}
              className="text-accent animate-spin"
            />
          )}
          <Icon
            name="chevron-down"
            size={14}
            className={`text-txt-3 transition-transform duration-150 ${
              open ? "rotate-180 text-txt-2" : ""
            }`}
          />
        </span>
      </button>

      {showManualInput && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={customInputPlaceholder || t("settings.modelPlaceholder")}
          aria-label={t("settings.modelsCustomOption")}
          className={`${INPUT_CLASS} font-mono ${className}`}
        />
      )}

      {popover && typeof document !== "undefined"
        ? createPortal(popover, document.body)
        : null}
    </div>
  );
});
