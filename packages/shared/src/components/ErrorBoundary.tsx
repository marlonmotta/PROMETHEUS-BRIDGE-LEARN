/**
 * @module ErrorBoundary
 * @description Componente de captura global de erros React.
 *
 * Error Boundaries em React requerem componentes class-based porque
 * os hooks `componentDidCatch` e `getDerivedStateFromError` não possuem
 * equivalentes em hooks funcionais (limitação do React até v18).
 *
 * ## Comportamento
 *
 * - Qualquer exceção não capturada nos filhos é interceptada aqui
 * - O erro é logado no console com stack trace completo
 * - A UI de fallback exibe uma mensagem amigável com botão de reload
 * - Ao clicar "Recarregar", a página inteira é recarregada (hard refresh)
 *
 * ## Posicionamento
 *
 * Deve envolver o `<App />` no `main.tsx` para capturar erros em
 * qualquer parte da árvore de componentes.
 */

import { Component, type ErrorInfo, type ReactNode } from "react";
import { t, getLocale } from "@pbl/shared/i18n";
import Icon from "./Icon";

interface Props {
  /** Componentes filhos a serem protegidos */
  children: ReactNode;
}

interface State {
  /** Se um erro foi capturado */
  hasError: boolean;
  /** Mensagem de erro para exibição (opcional) */
  errorMessage: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || t("errorBoundary.defaultError", getLocale()),
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("[PBL] Erro capturado pelo ErrorBoundary:", error);
    console.error("[PBL] Component stack:", errorInfo.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-bg flex items-center justify-center p-6 sm:p-8">
          <div
            role="alert"
            className="max-w-md w-full bg-bg-2 border border-border rounded p-7 sm:p-8 text-center"
          >
            <div className="w-12 h-12 mx-auto mb-4 rounded-sm bg-danger/12 border border-danger/30 text-danger flex items-center justify-center">
              <Icon name="alert-triangle" size={22} />
            </div>
            <h1 className="text-[20px] font-semibold text-txt tracking-[-0.02em] mb-2">
              {t("errorBoundary.title", getLocale())}
            </h1>
            <p className="text-[14px] text-txt-2 mb-5 leading-relaxed">
              {t("errorBoundary.description", getLocale())}
            </p>
            {this.state.errorMessage && (
              <pre className="text-[12px] font-mono text-danger bg-bg border border-border rounded-sm p-3 mb-5 text-left overflow-x-auto whitespace-pre-wrap break-words">
                {this.state.errorMessage}
              </pre>
            )}
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="pbl-btn-primary h-10 px-5 text-[14px]"
            >
              <Icon name="refresh" size={15} />
              {t("errorBoundary.reload", getLocale())}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
