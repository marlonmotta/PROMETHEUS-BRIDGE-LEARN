/**
 * @module ExportMenu
 * @description Menu dropdown acessível para exportar atividades em formatos legíveis
 * (PDF para impressão, Word editável, Página Web, Markdown) com descrições em linguagem simples.
 */

import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "./Icon";
import { useI18n } from "@pbl/shared/i18n";

interface Props {
  onExport: (format: string) => void;
  compact?: boolean;
}

interface MenuPos {
  top: number;
  left: number;
  openUpward: boolean;
}

export default memo(function ExportMenu({ onExport, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPos | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const { t } = useI18n();

  const updatePos = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const menuWidth = 250;
    const menuHeight = 228;
    const gap = 6;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const spaceBelow = viewportH - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const openUpward = spaceBelow < menuHeight && spaceAbove > spaceBelow;
    const left = Math.max(8, Math.min(rect.right - menuWidth, viewportW - menuWidth - 8));
    const top = openUpward ? rect.top - gap : rect.bottom + gap;

    setPos({ top, left, openUpward });
  }, []);

  useLayoutEffect(() => {
    if (open) updatePos();
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;

    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === "Tab") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, updatePos]);

  useEffect(() => {
    if (open) {
      itemRefs.current[0]?.focus();
    }
  }, [open]);

  function handleMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const count = items.length;
    const currentIdx = itemRefs.current.findIndex(
      (el) => el === document.activeElement,
    );
    if (e.key === "ArrowDown") {
      e.preventDefault();
      itemRefs.current[(currentIdx + 1) % count]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      itemRefs.current[(currentIdx - 1 + count) % count]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      itemRefs.current[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      itemRefs.current[count - 1]?.focus();
    }
  }

  const items = [
    {
      format: "pdf",
      label: t("export.pdfLabel"),
      desc: t("export.pdfDesc"),
      icon: "print",
    },
    {
      format: "docx",
      label: t("export.docxLabel"),
      desc: t("export.docxDesc"),
      icon: "file-text",
    },
    {
      format: "html",
      label: t("export.htmlLabel"),
      desc: t("export.htmlDesc"),
      icon: "eye",
    },
    {
      format: "md",
      label: t("export.mdLabel"),
      desc: t("export.mdDesc"),
      icon: "code",
    },
  ];

  const dropdown =
    open && pos ? (
      <div
        ref={menuRef}
        id={menuId}
        role="menu"
        onKeyDown={handleMenuKeyDown}
        style={{
          position: "fixed",
          left: pos.left,
          width: 250,
          top: pos.openUpward ? undefined : pos.top,
          bottom: pos.openUpward ? window.innerHeight - pos.top : undefined,
        }}
        className="z-[100] bg-bg-2 border border-border-strong rounded-sm shadow-[0_12px_32px_rgba(0,0,0,0.32)] p-1.5 pbl-popover-in"
      >
        {items.map((item, idx) => (
          <button
            key={item.format}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            role="menuitem"
            aria-label={`${t("a11y.exportAs")} ${item.format.toUpperCase()} — ${item.label}`}
            onClick={() => {
              onExport(item.format);
              setOpen(false);
              triggerRef.current?.focus();
            }}
            className="w-full text-left px-2.5 py-2 rounded-[6px] hover:bg-bg-3 focus-visible:bg-bg-3 transition-colors flex items-start gap-2.5"
          >
            <Icon
              name={item.icon}
              size={14}
              className="text-accent shrink-0 mt-0.5"
            />
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-txt leading-tight">
                {item.label}
              </div>
              <div className="text-[11px] text-txt-3 leading-snug mt-0.5">
                {item.desc}
              </div>
            </div>
          </button>
        ))}
      </div>
    ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={`inline-flex items-center gap-1.5 rounded-sm transition-colors font-medium ${
          compact
            ? "text-[12px] px-2.5 py-1.5 sm:py-1 text-txt hover:bg-bg-2"
            : "text-[12px] px-3 py-1.5 bg-bg-2 border border-border text-txt hover:border-border-strong hover:bg-bg-3"
        }`}
      >
        <Icon name="download" size={13} className="text-accent shrink-0" />
        <span>{t("export.button")}</span>
        <Icon
          name="chevron-down"
          size={12}
          className={`text-txt-3 transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {dropdown && typeof document !== "undefined"
        ? createPortal(dropdown, document.body)
        : null}
    </>
  );
});
