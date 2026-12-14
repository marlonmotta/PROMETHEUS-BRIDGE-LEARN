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
  hasPersona: boolean;
  hasResult: boolean;
}

export default function Sidebar({
  view,
  setView,
  hasPersona: _hasPersona,
  hasResult: _hasResult,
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

  return (
    <>
      {/* Dedicated mobile top bar — zero overlap on 320px+ */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-14 z-40 bg-bg-2/95 backdrop-blur-sm border-b border-border flex items-center justify-between px-3 no-print">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="w-11 h-11 rounded-sm border border-border bg-bg text-txt flex items-center justify-center hover:bg-bg-3 transition-colors cursor-pointer"
            aria-label={t("a11y.openMenu")}
            aria-expanded={open}
          >
            <Icon name="menu" size={18} />
          </button>
          <img
            src="/app-icon.png"
            alt=""
            className="w-7 h-7 rounded-full object-cover"
          />
        </div>
        <span
          className="w-2 h-2 rounded-full bg-ok"
          aria-hidden="true"
        />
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
          transition-[transform,width] duration-200 ease-out
          w-64 ${collapsed ? "md:w-[68px]" : "md:w-56 lg:w-60"}
          ${open ? "translate-x-0" : "-translate-x-full md:translate-x-0"}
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
            <div className="flex items-center gap-2 text-[12px] text-txt-2" title="Web">
              <span
                className="w-2 h-2 rounded-full inline-block bg-ok shrink-0"
                aria-hidden="true"
              />
              <span className={collapsed ? "md:hidden" : ""}>Web</span>
            </div>
          }
        />
      </aside>
    </>
  );
}
