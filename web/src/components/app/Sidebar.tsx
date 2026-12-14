/**
 * @module Sidebar (Web)
 * @description Barra lateral responsiva da versão web.
 *
 * - Em telas >= md (768px): fixa com suporte a recolher para icon rail (68px)
 * - Em mobile (< 768px): top bar dedicada (56px) + drawer deslizante
 */

import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { type View } from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import SidebarContent from "@pbl/shared/components/SidebarContent";
import { useI18n } from "@pbl/shared/i18n";

interface Props {
  view: View;
  setView: (v: View) => void;
  hasPersona?: boolean;
  hasResult?: boolean;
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

  // Close on Escape
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Lock body scroll when sidebar is open on mobile
  useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const currentViewLabel = t(VIEW_LABEL_KEYS[view] ?? "nav.home");
  const modeDot = aiMode === "online" ? "bg-accent" : "bg-gold";
  const modeLabel =
    aiMode === "online" ? t("sidebar.modeCloud") : t("sidebar.modeManual");

  return (
    <>
      {/* Dedicated mobile top bar — solid surface, section label & mode indicator */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 z-40 bg-bg-2 border-b border-border flex items-center justify-between gap-2 px-3 no-print">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="w-10 h-10 rounded-sm border border-border bg-bg text-txt flex items-center justify-center hover:bg-bg-3 transition-colors shrink-0 cursor-pointer"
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
            className={`w-2 h-2 rounded-full ${modeDot}`}
            aria-hidden="true"
          />
          <span>{modeLabel}</span>
        </span>
      </div>

      {/* Mobile overlay */}
      {open && (
        <div
          className="md:hidden fixed inset-0 bg-black/60 z-40"
          onClick={() => setOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`
          bg-bg-2 border-r border-border flex flex-col py-4 px-3 gap-2 no-print shrink-0
          fixed md:sticky z-50 md:z-auto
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
            <>
              <Link
                to="/"
                aria-label={t("a11y.backToHome")}
                className="w-7 h-7 flex items-center justify-center rounded-sm text-txt-2 hover:text-txt hover:bg-bg-3 transition-colors shrink-0"
                title={t("a11y.backToHome")}
              >
                <Icon name="arrow-left" size={15} />
              </Link>
              {/* Close button (mobile only) */}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="md:hidden order-last ml-auto w-9 h-9 flex items-center justify-center rounded-sm text-txt-2 hover:text-txt hover:bg-bg-3 transition-colors cursor-pointer"
                aria-label={t("a11y.closeMenu")}
              >
                <Icon name="x" size={17} />
              </button>
            </>
          }
          statusSlot={
            <div
              className="flex items-center gap-2 text-[12px] text-txt-2"
              title={`Web · ${modeLabel}`}
            >
              <span
                className={`w-2 h-2 rounded-full inline-block shrink-0 ${modeDot}`}
                aria-hidden="true"
              />
              <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>
                <span>Web</span>
                <span className="text-txt-3"> · {modeLabel}</span>
              </span>
            </div>
          }
        />
      </aside>
    </>
  );
}
