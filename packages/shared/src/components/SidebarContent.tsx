/**
 * @module SidebarContent
 * @description Conteúdo interno da sidebar compartilhado entre web e desktop.
 *
 * Suporta modo expandido e modo recolhido (icon rail) para máxima área útil
 * em telas médias, notebooks e janelas split-screen.
 */

import { memo, type ReactNode } from "react";
import { type View } from "@pbl/shared/constants";
import Icon from "@pbl/shared/components/Icon";
import { useI18n } from "@pbl/shared/i18n";
import { type TranslationKey } from "../i18n/types";

/** Configuração dos itens de navegação */
const NAV_ITEMS: { id: View; labelKey: TranslationKey; icon: string }[] = [
  { id: "home", labelKey: "nav.home", icon: "home" },
  { id: "personas", labelKey: "nav.personas", icon: "user" },
  { id: "history", labelKey: "nav.history", icon: "clock" },
  { id: "manager", labelKey: "nav.manager", icon: "folder" },
  { id: "settings", labelKey: "nav.settings", icon: "settings" },
];

interface Props {
  /** View ativa */
  view: View;
  /** Callback de navegação */
  onNavigate: (v: View) => void;
  /** Conteúdo extra no header do logo (ex: back link, close button) */
  headerSlot?: ReactNode;
  /** Conteúdo no rodapé (ex: Ollama indicator, "Web" badge) */
  statusSlot: ReactNode;
  /** Se true, renderiza no modo compacto (apenas ícones) em telas md+ */
  collapsed?: boolean;
  /** Callback para alternar entre modo expandido e recolhido */
  onToggleCollapse?: () => void;
}

export default memo(function SidebarContent({
  view,
  onNavigate,
  headerSlot,
  statusSlot,
  collapsed = false,
  onToggleCollapse,
}: Props) {
  const { t } = useI18n();
  return (
    <>
      {/* Brand header */}
      <div
        className={`flex items-center pb-4 border-b border-border mb-2 ${
          collapsed
            ? "md:flex-col md:gap-2 md:px-0 gap-2.5 px-1.5"
            : "gap-2.5 px-1.5"
        }`}
      >
        {headerSlot}
        <img
          src="/app-icon.png"
          alt="PBL"
          className="w-8 h-8 rounded-full object-cover shrink-0"
        />
        <div className={`min-w-0 flex-1 ${collapsed ? "md:hidden" : ""}`}>
          <span className="block text-[15px] font-semibold text-txt tracking-[-0.02em] leading-tight">
            PBL
          </span>
          <span className="block text-[9px] text-txt-3 tracking-[0.04em] truncate mt-0.5">
            PROMETHEUS · BRIDGE · LEARN
          </span>
        </div>
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
            title={collapsed ? "Expandir barra lateral" : "Recolher barra lateral"}
            className="hidden md:flex w-7 h-7 items-center justify-center rounded-sm text-txt-3 hover:text-txt hover:bg-bg-3 transition-colors shrink-0"
          >
            <Icon name="panel-left" size={15} />
          </button>
        )}
      </div>

      {/* Nav items */}
      <nav className="flex flex-col gap-1 flex-1">
        {NAV_ITEMS.map((item) => {
          const active = view === item.id;
          const label = t(item.labelKey);
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              title={collapsed ? label : undefined}
              className={`relative overflow-hidden flex items-center rounded-sm text-[13px] font-sans text-left transition-colors cursor-pointer min-h-[42px] md:min-h-[38px] ${
                collapsed
                  ? "md:justify-center md:px-0 gap-2.5 px-3 py-2"
                  : "gap-2.5 px-3 py-2"
              } ${
                active
                  ? "bg-bg-3 text-txt font-medium"
                  : "text-txt-2 hover:bg-bg-3/60 hover:text-txt"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 inset-y-0 w-[3px] bg-accent"
                />
              )}
              <Icon
                name={item.icon}
                size={16}
                className={active ? "text-accent shrink-0" : "text-txt-3 shrink-0"}
              />
              <span className={`truncate ${collapsed ? "md:hidden" : ""}`}>
                {label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Status + Version */}
      <div
        className={`flex flex-col gap-1.5 pt-3 border-t border-border mt-auto ${
          collapsed ? "md:items-center md:px-0 px-1.5" : "px-1.5"
        }`}
      >
        {statusSlot}
        <span
          className={`text-[11px] font-mono text-txt-3 tabular-nums ${
            collapsed ? "md:hidden pl-3.5" : "pl-3.5"
          }`}
        >
          v
          {(globalThis as unknown as Record<string, string>).__APP_VERSION__ ??
            "dev"}
        </span>
      </div>
    </>
  );
});
