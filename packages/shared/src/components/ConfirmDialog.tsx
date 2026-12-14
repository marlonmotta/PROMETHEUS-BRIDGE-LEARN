/**
 * @module ConfirmDialog
 * @description Modal de confirmação acessível reutilizável (WAI-ARIA dialog).
 *
 * - `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, `aria-describedby`
 * - Fecha com a tecla `Escape` e clique no backdrop
 * - Foco inicial no botão seguro (Cancelar) e restaura foco ao elemento anterior ao fechar
 */

import { memo, useEffect, useId, useRef, type ReactNode } from "react";

interface Props {
  open: boolean;
  title: string;
  description: ReactNode;
  cancelLabel: string;
  confirmLabel: string;
  tone?: "danger" | "default";
  onCancel: () => void;
  onConfirm: () => void;
}

export default memo(function ConfirmDialog({
  open,
  title,
  description,
  cancelLabel,
  confirmLabel,
  tone = "danger",
  onCancel,
  onConfirm,
}: Props) {
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    cancelBtnRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="bg-bg-2 border border-border-strong rounded p-6 max-w-sm w-full shadow-[0_16px_48px_rgba(0,0,0,0.45)] pbl-popover-in"
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id={titleId}
          className={`text-[16px] font-semibold mb-2 ${
            tone === "danger" ? "text-txt" : "text-txt"
          }`}
        >
          {title}
        </h3>
        <div
          id={descId}
          className="text-txt-2 text-[13px] leading-relaxed mb-6"
        >
          {description}
        </div>
        <div className="flex gap-2 justify-end">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            className="pbl-btn-secondary text-[13px] px-4 py-2"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={
              tone === "danger"
                ? "pbl-btn-danger text-[13px] px-4 py-2"
                : "pbl-btn-primary text-[13px] px-4 py-2"
            }
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
});
