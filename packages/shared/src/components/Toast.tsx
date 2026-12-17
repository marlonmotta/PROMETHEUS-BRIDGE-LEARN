/**
 * @module Toast
 * @description Sistema de notificações toast da aplicação PBL.
 *
 * Implementa um sistema global de toasts que pode ser invocado de qualquer
 * parte da aplicação (dentro ou fora de componentes React) via a função
 * exportada `toast()`.
 *
 * ## Arquitetura
 *
 * O pattern usado é "module-level singleton": uma referência global
 * (`addToastGlobal`) aponta para o método `addToast` do `ToastContainer`
 * montado no root da app. Isso permite chamar `toast()` de funções
 * puras, handlers assíncronos e módulos utilitários sem prop drilling.
 *
 * ## Limpeza automática
 *
 * Cada toast é removido automaticamente após 4 segundos. O timer é
 * implementado via `setTimeout` dentro do callback de `addToast`, e
 * como usamos IDs incrementais (via `useRef`), o cleanup é seguro
 * mesmo se múltiplos toasts forem exibidos simultaneamente.
 */

import { useState, useEffect, useCallback, useRef } from "react";
import Icon from "./Icon";
import { useI18n } from "@pbl/shared/i18n";

/** Tipos visuais de toast suportados */
type ToastType = "success" | "error" | "info";

/** Ação opcional exibida dentro do toast (ex: Desfazer) */
export interface ToastAction {
  label: string;
  onClick: () => void;
}

/** Estrutura interna de um toast na fila */
interface ToastItem {
  /** ID incremental único para key e remoção */
  id: number;
  /** Mensagem exibida ao usuário */
  message: string;
  /** Tipo visual (define cor e ícone) */
  type: ToastType;
  /** Ação opcional clicável */
  action?: ToastAction;
}

/** Mapa de tipo → nome do ícone */
const ICON_MAP: Record<ToastType, string> = {
  success: "check",
  error: "x",
  info: "info",
};

/** Mapa de tipo → classes CSS de borda e ícone (superfície neutra de alto contraste) */
const COLOR_MAP: Record<ToastType, { container: string; icon: string }> = {
  success: {
    container: "border-border border-l-2 border-l-ok bg-bg-2 text-txt",
    icon: "text-ok",
  },
  error: {
    container: "border-border border-l-2 border-l-danger bg-bg-2 text-txt",
    icon: "text-danger",
  },
  info: {
    container: "border-border border-l-2 border-l-accent bg-bg-2 text-txt",
    icon: "text-accent",
  },
};

/**
 * Referência global para o método `addToast` do `ToastContainer`.
 * Setada quando o componente monta e limpa quando desmonta.
 */
let addToastGlobal:
  | ((message: string, type?: ToastType, action?: ToastAction) => void)
  | null = null;

/**
 * Exibe uma notificação toast na interface.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function toast(
  message: string,
  type: ToastType = "info",
  action?: ToastAction,
) {
  if (addToastGlobal) {
    addToastGlobal(message, type, action);
  }
}

/**
 * Container de toasts que deve ser montado uma única vez no root da app.
 *
 * Renderiza os toasts no canto inferior direito da tela com animação
 * de slide-in. Cada toast pode ser fechado manualmente pelo botão X
 * ou será removido automaticamente após 4 segundos.
 */
export default function ToastContainer() {
  const { t } = useI18n();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const counterRef = useRef(0);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  const addToast = useCallback(
    (message: string, type: ToastType = "info", action?: ToastAction) => {
      const id = ++counterRef.current;
      setToasts((prev) => [...prev.slice(-2), { id, message, type, action }]);
      const duration = action ? 6000 : 4000;
      const timer = setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
        timersRef.current.delete(timer);
      }, duration);
      timersRef.current.add(timer);
    },
    [],
  );

  // Registra/limpa a referência global quando o componente monta/desmonta
  useEffect(() => {
    addToastGlobal = addToast;
    const timers = timersRef.current;
    return () => {
      addToastGlobal = null;
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [addToast]);

  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-60 flex flex-col gap-2 pointer-events-none">
      {toasts.map((item) => {
        const style = COLOR_MAP[item.type];
        return (
          <div
            key={item.id}
            role={item.type === "error" ? "alert" : "status"}
            aria-live={item.type === "error" ? "assertive" : "polite"}
            className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-sm border shadow-[0_8px_24px_rgba(0,0,0,0.35)] text-[13px] font-medium animate-slide-in ${style.container}`}
          >
            <Icon
              name={ICON_MAP[item.type] as keyof typeof ICON_MAP}
              size={15}
              className={`shrink-0 ${style.icon}`}
            />
            <span className="leading-snug flex-1">{item.message}</span>
            {item.action && (
              <button
                type="button"
                onClick={() => {
                  item.action?.onClick();
                  setToasts((prev) => prev.filter((x) => x.id !== item.id));
                }}
                className="text-[12px] font-semibold text-accent hover:text-accent-2 px-2.5 py-1 rounded-sm bg-bg-3 transition-colors shrink-0"
              >
                {item.action.label}
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setToasts((prev) => prev.filter((x) => x.id !== item.id))
              }
              className="ml-0.5 w-7 h-7 flex items-center justify-center rounded-sm text-txt-3 hover:text-txt hover:bg-bg-3 transition-colors shrink-0"
              aria-label={t("a11y.closeNotification")}
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
