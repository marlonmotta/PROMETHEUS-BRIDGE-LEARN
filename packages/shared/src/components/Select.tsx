/**
 * @module Select
 * @description Dropdown customizado acessível (WAI-ARIA combobox + listbox)
 * que substitui o popup nativo do <select> com a linguagem visual do PBL.
 *
 * Recursos:
 * - Renderizado via Portal em `document.body` (nunca cortado por `overflow-hidden`)
 * - Flip automático para cima quando próximo à borda inferior da viewport
 * - Navegação completa por teclado (Setas, Home, End, Enter, Space, Escape, busca por letra)
 * - Suporte total a tema escuro e claro via design tokens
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

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface Props {
  /** Valor selecionado atualmente */
  value: string;
  /** Lista de opções */
  options: SelectOption[];
  /** Callback disparado ao selecionar uma opção */
  onChange: (value: string) => void;
  /** Placeholder exibido quando nenhuma opção corresponde ao value */
  placeholder?: string;
  /** Rótulo acessível quando não houver <label> associado via id */
  ariaLabel?: string;
  /** ID do elemento (para associar com <label htmlFor>) */
  id?: string;
  /** Altura do trigger */
  size?: "sm" | "md";
  /** Classes adicionais no botão trigger */
  className?: string;
  /** Desabilita o seletor */
  disabled?: boolean;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
}

export default memo(function Select({
  value,
  options,
  onChange,
  placeholder,
  ariaLabel,
  id,
  size = "md",
  className = "",
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [pos, setPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typeaheadRef = useRef<{ buffer: string; timer: ReturnType<typeof setTimeout> | null }>({
    buffer: "",
    timer: null,
  });

  const listboxId = useId();

  const selectedIndex = useMemo(
    () => options.findIndex((o) => o.value === value),
    [options, value],
  );

  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  const findNextEnabled = useCallback(
    (start: number, step: 1 | -1) => {
      if (options.length === 0) return -1;
      let idx = start;
      for (let i = 0; i < options.length; i++) {
        idx = (idx + step + options.length) % options.length;
        if (!options[idx].disabled) return idx;
      }
      return -1;
    },
    [options],
  );

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const gap = 6;
    const desiredMax = 256;
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;

    const spaceBelow = Math.max(0, viewportH - rect.bottom - gap - 12);
    const spaceAbove = Math.max(0, rect.top - gap - 12);
    const openUpward = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      110,
      Math.min(desiredMax, openUpward ? spaceAbove : spaceBelow),
    );

    const width = Math.min(rect.width, viewportW - 16);
    const left = Math.max(8, Math.min(rect.left, viewportW - width - 8));
    const top = openUpward ? rect.top - gap : rect.bottom + gap;

    setPos({ top, left, width, openUpward, maxHeight });
  }, []);

  const openMenu = useCallback(
    (initialIdx?: number) => {
      if (disabled) return;
      updatePosition();
      setOpen(true);
      if (typeof initialIdx === "number" && initialIdx >= 0) {
        setHighlightedIndex(initialIdx);
      } else if (selectedIndex >= 0 && !options[selectedIndex]?.disabled) {
        setHighlightedIndex(selectedIndex);
      } else {
        setHighlightedIndex(findNextEnabled(-1, 1));
      }
    },
    [disabled, findNextEnabled, options, selectedIndex, updatePosition],
  );

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setHighlightedIndex(-1);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const commitOption = useCallback(
    (opt: SelectOption) => {
      if (opt.disabled) return;
      onChange(opt.value);
      closeMenu(true);
    },
    [closeMenu, onChange],
  );

  // Recalculate position when opened or on resize/scroll
  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    function handleMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        listRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    }

    function handleResizeOrScroll(e: Event) {
      // Allow scrolling inside the dropdown list itself
      if (e.type === "scroll" && listRef.current?.contains(e.target as Node)) {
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

  // Cleanup pending typeahead timer on unmount
  useEffect(() => {
    const ta = typeaheadRef.current;
    return () => {
      if (ta.timer) clearTimeout(ta.timer);
    };
  }, []);

  // Keep highlighted option visible inside scrollable list
  useEffect(() => {
    if (!open || highlightedIndex < 0 || !listRef.current) return;
    const item = listRef.current.children[highlightedIndex] as
      | HTMLElement
      | undefined;
    item?.scrollIntoView?.({ block: "nearest" });
  }, [open, highlightedIndex]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;

    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        openMenu(
          selectedIndex >= 0
            ? selectedIndex
            : findNextEnabled(options.length, -1),
        );
      }
      return;
    }

    switch (e.key) {
      case "Escape":
        e.preventDefault();
        closeMenu(true);
        break;
      case "Tab":
        closeMenu(false);
        break;
      case "ArrowDown":
        e.preventDefault();
        setHighlightedIndex((prev) => findNextEnabled(prev, 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setHighlightedIndex((prev) =>
          findNextEnabled(prev < 0 ? options.length : prev, -1),
        );
        break;
      case "Home":
        e.preventDefault();
        setHighlightedIndex(findNextEnabled(-1, 1));
        break;
      case "End":
        e.preventDefault();
        setHighlightedIndex(findNextEnabled(options.length, -1));
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (highlightedIndex >= 0 && options[highlightedIndex]) {
          commitOption(options[highlightedIndex]);
        } else {
          closeMenu(true);
        }
        break;
      default:
        // Type-ahead search by prefix
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const ta = typeaheadRef.current;
          ta.buffer += e.key.toLowerCase();
          if (ta.timer) clearTimeout(ta.timer);
          ta.timer = setTimeout(() => {
            ta.buffer = "";
          }, 500);
          const matchIdx = options.findIndex(
            (o) => !o.disabled && o.label.toLowerCase().startsWith(ta.buffer),
          );
          if (matchIdx >= 0) setHighlightedIndex(matchIdx);
        }
        break;
    }
  }

  const sizeClass = size === "sm" ? "h-10 sm:h-9 px-2.5" : "h-10 px-3.5";
  const displayLabel = selectedOption?.label ?? placeholder ?? "";
  const isPlaceholder = !selectedOption || selectedOption.value === "";

  const menu =
    open && pos ? (
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={ariaLabel}
        style={{
          position: "fixed",
          left: pos.left,
          width: pos.width,
          maxHeight: pos.maxHeight,
          top: pos.openUpward ? undefined : pos.top,
          bottom: pos.openUpward ? window.innerHeight - pos.top : undefined,
        }}
        className="z-[100] bg-bg-2 border border-border-strong rounded-sm shadow-[0_12px_32px_rgba(0,0,0,0.32)] p-1 overflow-y-auto pbl-popover-in"
      >
        {options.map((opt, idx) => {
          const isSelected = opt.value === value;
          const isHighlighted = idx === highlightedIndex;
          return (
            <li
              key={`${opt.value}-${idx}`}
              id={`${listboxId}-opt-${idx}`}
              role="option"
              aria-selected={isSelected}
              aria-disabled={opt.disabled || undefined}
              onMouseEnter={() => {
                if (!opt.disabled) setHighlightedIndex(idx);
              }}
              onMouseDown={(e) => {
                // Keep focus on trigger until commit
                e.preventDefault();
              }}
              onClick={() => commitOption(opt)}
              className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-[6px] text-[13px] leading-snug select-none transition-colors ${
                opt.disabled
                  ? "opacity-45 cursor-not-allowed text-txt-3"
                  : "cursor-pointer"
              } ${
                !opt.disabled && isHighlighted
                  ? "bg-bg-3 text-txt"
                  : !opt.disabled && isSelected
                    ? "text-txt font-medium"
                    : !opt.disabled
                      ? "text-txt-2"
                      : ""
              }`}
            >
              <span className="truncate">{opt.label}</span>
              {isSelected && (
                <Icon
                  name="check"
                  size={13}
                  className="text-accent shrink-0"
                />
              )}
            </li>
          );
        })}
      </ul>
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={
          open && highlightedIndex >= 0
            ? `${listboxId}-opt-${highlightedIndex}`
            : undefined
        }
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`pbl-field w-full inline-flex items-center justify-between gap-2 bg-bg border rounded-sm text-[13px] text-left transition-colors ${sizeClass} ${
          open
            ? "border-accent"
            : "border-border hover:border-border-strong"
        } ${disabled ? "opacity-50 cursor-not-allowed" : ""} ${className}`}
      >
        <span
          className={`truncate ${isPlaceholder ? "text-txt-2" : "text-txt"}`}
        >
          {displayLabel}
        </span>
        <Icon
          name="chevron-down"
          size={14}
          className={`text-txt-3 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-txt-2" : ""
          }`}
        />
      </button>
      {menu && typeof document !== "undefined"
        ? createPortal(menu, document.body)
        : null}
    </>
  );
});
