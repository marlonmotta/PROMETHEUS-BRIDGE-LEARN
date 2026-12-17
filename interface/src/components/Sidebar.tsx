/**
 * @module Sidebar (Desktop)
 * @description Barra lateral adaptativa do desktop.
 *
 * - Em janelas >= md (768px): fixa com suporte a recolher para icon rail (64px)
 * - Em janelas estreitas (< 768px, ex: split-screen): top bar + drawer deslizante
 */

import { useState, useEffect } from "react";
import { type View } from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import SidebarContent from "@pbl/shared/components/SidebarContent";
import { useI18n } from "@pbl/shared/i18n";

interface Props {
  view: View;
  setView: (v: View) => void;
  ollamaOnline: boolean;
  aiMode?: "offline" | "online" | "manual";
}

const VIEW_LABEL_KEYS: Partial<Record<View, "nav.home" | "nav.personas" | "nav.history" | "nav.manager" | "nav.settings">> = {
  home: "nav.home",
  personas: "nav.personas",
  history: "nav.history",
  manager: "nav.manager",
  settings: "nav.settings",
};

export default function Sidebar({
  view,
  setView,
  ollamaOnline,
  aiMode = "manual",
}: Props) {
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem("pbl_sidebar_collapsed") === "true";
    } catch {
      return false;
    }
  });
  const { t } = useI18n();

  function navigate(v: View) {
    setView(v);
    setOpen(false);
  }

  function toggleCollapse() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("pbl_sidebar_collapsed", String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const statusDot =
    aiMode === "offline"
      ? ollamaOnline
        ? "bg-ok"
        : "bg-danger"
      : aiMode === "online"
        ? "bg-accent"
        : "bg-gold";

  const statusText =
    aiMode === "offline"
      ? ollamaOnline
        ? t("sidebar.modeLocalOnline")
        : t("sidebar.modeLocalOffline")
      : aiMode === "online"
        ? t("sidebar.modeCloud")
        : t("sidebar.modeManual");

  const currentViewLabel = t(VIEW_LABEL_KEYS[view] ?? "nav.home");

  return (
    <>
      {/* Compact top bar when desktop window is resized narrow (< md) */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 z-40 bg-bg-2 border-b border-border flex items-center justify-between gap-2 px-3 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="w-10 h-10 rounded-sm border border-border bg-bg text-txt flex items-center justify-center hover:bg-bg-3 transition-colors shrink-0"
            aria-label={t("a11y.openMenu")}
            aria-expanded={open}
          >
            <Icon name="menu" size={18} />
          </button>
          <img
            src="/app-icon.png"
            alt=""
            className="w-7 h-7 rounded-full object-cover shrink-0"
          />
          <span
            aria-hidden="true"
            className="text-[14px] font-semibold text-txt truncate"
          >
            {currentViewLabel}
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-txt-2 shrink-0">
          <span
            className={`w-2 h-2 rounded-full ${statusDot}`}
            aria-hidden="true"
          />
          <span>{statusText}</span>
        </span>
      </div>

      {/* Narrow window overlay */}
      {open && (
        <div
          className="md:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setOpen(false)}
        />
      )}

      <aside
        className={`
          bg-bg-2 border-r border-border flex flex-col py-4 px-3 gap-2 no-print shrink-0
          fixed md:static z-50 md:z-auto
          top-0 left-0 h-screen
          transition-[transform,width,visibility] duration-200 ease-out
          w-64 ${collapsed ? "md:w-[68px]" : "md:w-56 lg:w-60"}
          ${open ? "translate-x-0 visible" : "-translate-x-full invisible md:visible md:translate-x-0"}
        `}
        role="navigation"
        aria-label={t("a11y.mainNavigation")}
      >
        <SidebarContent
          view={view}
          onNavigate={navigate}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
          headerSlot={
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="md:hidden order-last ml-auto w-8 h-8 flex items-center justify-center rounded-sm text-txt-2 hover:text-txt hover:bg-bg-3 transition-colors"
              aria-label={t("a11y.closeMenu")}
            >
              <Icon name="x" size={17} />
            </button>
          }
          statusSlot={
            <div
              className="flex items-center gap-2 text-[12px] text-txt-2"
              title={statusText}
            >
              <span
                className={`w-2 h-2 rounded-full inline-block shrink-0 ${statusDot}`}
                aria-hidden="true"
              />
              <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>
                {statusText}
              </span>
            </div>
          }
        />
      </aside>
    </>
  );
}
