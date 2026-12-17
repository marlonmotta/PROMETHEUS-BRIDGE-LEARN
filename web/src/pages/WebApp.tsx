/**
 * @module WebApp
 * @description Orchestrator do PBL Web App (/app).
 *
 * Usa `useReducer` com o `appReducer` compartilhado para gerenciar
 * todo o estado da aplicação via dispatch de ações tipadas.
 * Isso elimina os 15+ useState individuais que causavam re-renders cascata.
 *
 * O `AbortController` é usado para cancelar chamadas de IA pendentes
 * quando o componente é desmontado ou quando uma nova geração é iniciada.
 *
 * @architecture
 * WebApp existe como componente separado de `interface/src/App.tsx` (desktop)
 * porque as duas plataformas compartilham toda a lógica de estado (`appReducer`,
 * `persistState`) e os componentes de UI (`ManagerView`, `SettingsView`, etc.),
 * mas diferem em **como acessam o backend**:
 *
 * - Web: `WebAdapter` - fetch direto para APIs de IA, localStorage, download via Blob
 * - Desktop: `invoke()` do Tauri - commands Rust, sistema de arquivos nativo, keytar
 *
 * O contrato entre as plataformas é a interface `IAppService` em `lib/services/types.ts`.
 * Qualquer nova feature que tocar o backend precisa implementar os dois lados.
 *
 * Ciclo de vida crítico:
 * 1. `useReducer(appReducer, createInitialState)` - monta com dados do localStorage
 * 2. `useEffect([settings, history, favorites])` → `persistState()` - persiste mudanças
 * 3. `dispatch(action)` no handler → reducer retorna novo estado → useEffect dispara
 * NUNCA chamar persistState() dentro do reducer (quebraria a pureza da função).
 */

import {
  useReducer,
  useEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useService } from "@/providers/useService";
import { SUBJECTS, applyTheme, type HistoryItem, type Persona, type Settings, type View } from "@pbl/shared/constants";
import { buildPromptPayload } from "@pbl/shared/promptBuilder";
import { wrapExamContentWithHeader, buildExamHtml } from "@pbl/shared/examTemplate";
import {
  appReducer,
  createInitialState,
  persistSettings,
  persistHistory,
  persistFavorites,
} from "@pbl/shared/appReducer";
import Sidebar from "@/components/app/Sidebar";
import HomeView from "@pbl/shared/components/views/HomeView";
import DashboardView from "@pbl/shared/components/views/DashboardView";
import HistoryView from "@pbl/shared/components/views/HistoryView";
import ManagerView from "@/components/app/WebManagerWrapper";
import SettingsView from "@pbl/shared/components/views/SettingsView";
import ToastContainer, { toast } from "@pbl/shared/components/Toast";
import { useImportFile } from "@/hooks/useImportFile";
import { I18nProvider, t as tStandalone, useI18n } from "@pbl/shared/i18n";

export default function WebApp() {
  const service = useService();
  const [state, dispatch] = useReducer(
    appReducer,
    undefined,
    createInitialState,
  );
  const [loadingPersonas, setLoadingPersonas] = useState(true);

  const hasCheckedOnlineRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // ── Persistência granular (evita reserializar history inteiro ao favoritar) ──
  const { settings, history, favorites } = state;
  useEffect(() => {
    persistSettings(settings);
  }, [settings]);
  useEffect(() => {
    persistHistory(history);
  }, [history]);
  useEffect(() => {
    persistFavorites(favorites);
  }, [favorites]);

  // ── Aplicação do tema visual (escuro / claro / sistema) ──
  useEffect(() => {
    const theme = settings.theme ?? "dark";
    applyTheme(theme);
    if (theme !== "system" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [settings.theme]);

  // ── Inicialização ──
  useEffect(() => {
    // Usa cache com TTL de 24h no WebAdapter para evitar 220+ requisições ao GitHub a cada reload.
    // O botão "Buscar novas personas" na Biblioteca invalida o cache sob demanda.
    service
      .loadPersonas()
      .then((raw) => {
        if (raw && Array.isArray(raw)) {
          const personas = raw.map((p) => ({
            ...p,
            _source: p._source || "remote",
          }));
          dispatch({ type: "SET_PERSONAS", personas });
          // Auto-select first persona alphabetically (desktop parity)
          const sorted = [...personas].sort((a, b) =>
            (a.meta?.display_name || "").localeCompare(
              b.meta?.display_name || "",
            ),
          );
          if (sorted.length > 0) {
            dispatch({ type: "SET_SELECTED_PERSONA", persona: sorted[0] });
          }
        }
      })
      .catch((e) => console.warn("[PBL] Falha ao carregar personas:", e))
      .finally(() => setLoadingPersonas(false));

    service
      .getApiKey()
      .then((key) => {
        if (key) dispatch({ type: "PATCH_SETTINGS", partial: { apiKey: key } });
      })
      .catch((e) => console.warn("[PBL] Falha ao carregar API key:", e));
  }, [service]);

  // ── Atualização online de personas (uma vez) ──
  useEffect(() => {
    if (state.personas.length === 0 || hasCheckedOnlineRef.current) return;
    hasCheckedOnlineRef.current = true;
    // Na web, loadPersonas já busca do GitHub. Não precisa refazer.
  }, [state.personas.length]);

  // ── Cleanup: aborta fetch pendente ao desmontar ──
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // ── Handlers ──

  const saveSettings = useCallback(
    (s: Settings) => {
      dispatch({ type: "SET_SETTINGS", settings: s });
      if (s.apiKey !== undefined) {
        service
          .saveApiKey(s.apiKey)
          .catch((e) => console.warn("[PBL] Falha ao salvar API key:", e));
      }
    },
    [service],
  );

  const handleCancelGenerate = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: "SET_GENERATING", generating: false });
  }, []);

  const handleGenerate = useCallback(async () => {
    if (!state.selectedPersona || !state.content) return;

    // Cancela geração anterior se ainda estiver em andamento
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    dispatch({ type: "SET_GENERATING", generating: true });

    const payload = buildPromptPayload(
      state.selectedPersona,
      state.content,
      state.subject,
      state.difficulty,
      state.settings,
    );

    // Modo manual — entrega pedido completo (identidade + instrução + conteúdo)
    if (state.settings.mode === "manual") {
      const manualPrompt = payload.systemPrompt
        ? `${payload.systemPrompt}\n\n---\n\n${payload.rewriteInstruction}`
        : payload.rewriteInstruction;
      dispatch({
        type: "GENERATION_COMPLETE",
        result: manualPrompt,
        fullPrompt: manualPrompt,
      });
      return;
    }

    // Modo online: chama a IA via WebAdapter
    try {
      const res = await service.invokeAI({
        mode: state.settings.mode,
        provider: payload.provider,
        apiKey: state.settings.apiKey || "",
        model: payload.model,
        systemPrompt: payload.systemPrompt,
        userContent: payload.rewriteInstruction,
      });

      // Verifica se a geração foi cancelada enquanto aguardava
      if (controller.signal.aborted) return;

      dispatch({
        type: "GENERATION_COMPLETE",
        result: res,
        fullPrompt: payload.rewriteInstruction,
      });
    } catch (e) {
      if (controller.signal.aborted) return;
      dispatch({
        type: "GENERATION_COMPLETE",
        result: `${tStandalone("errors.aiError", state.settings.interfaceLanguage)}: ${e}\n\n${tStandalone("errors.manualFallback", state.settings.interfaceLanguage)}\n\n${payload.rewriteInstruction}`,
        fullPrompt: payload.rewriteInstruction,
      });
    }
  }, [
    state.selectedPersona,
    state.content,
    state.subject,
    state.difficulty,
    state.settings,
    service,
  ]);

  const handleSaveHistory = useCallback(() => {
    const now = new Date();
    const item: HistoryItem = {
      persona: state.selectedPersona?.meta?.display_name || "",
      personaId: state.selectedPersona?.meta?.id,
      subject: SUBJECTS[state.subject] || state.subject,
      subjectKey: state.subject,
      content: state.content,
      result: state.result,
      date:
        now.toLocaleString(state.settings.interfaceLanguage || "pt-BR", {
          day: "2-digit", month: "2-digit", year: "numeric",
          hour: "2-digit", minute: "2-digit",
        }),
    };
    dispatch({ type: "ADD_HISTORY", item });
  }, [state.selectedPersona, state.subject, state.content, state.result, state.settings.interfaceLanguage]);

  const { handleImportFile } = useImportFile({ settings: state.settings, dispatch });

  const handleListModels = useCallback(
    (provider: string, apiKey: string, ollamaUrl?: string) =>
      service.listModels(provider, apiKey, ollamaUrl),
    [service],
  );

  const handleTestConnection = useCallback(
    (params: {
      mode: "offline" | "online";
      provider: string;
      apiKey: string;
      model: string;
      ollamaUrl?: string;
    }) => service.testConnection(params),
    [service],
  );

  // ── Callbacks estáveis (evitam re-render em cascata ao digitar) ──
  const handleSetView = useCallback((v: View) => dispatch({ type: "SET_VIEW", view: v }), []);
  const handleNewAdaptation = useCallback(() => dispatch({ type: "SET_VIEW", view: "personas" }), []);
  const handleSelectPersona = useCallback((p: Persona) => dispatch({ type: "SET_SELECTED_PERSONA", persona: p }), []);
  const handleToggleFavorite = useCallback((id: string) => dispatch({ type: "TOGGLE_FAVORITE", id }), []);
  const handleContentChange = useCallback((c: string) => dispatch({ type: "SET_CONTENT", content: c }), []);
  const handleSubjectChange = useCallback((s: string) => dispatch({ type: "SET_SUBJECT", subject: s }), []);
  const handleDifficultyChange = useCallback((d: string) => dispatch({ type: "SET_DIFFICULTY", difficulty: d }), []);
  const handlePatchSettings = useCallback((partial: Partial<Settings>) => dispatch({ type: "PATCH_SETTINGS", partial }), []);
  const handleLoadHistory = useCallback(
    (item: HistoryItem) => {
      const matchedPersona = state.personas.find(
        (p) =>
          (item.personaId && p.meta?.id === item.personaId) ||
          p.meta?.display_name === item.persona,
      );
      if (matchedPersona) {
        dispatch({ type: "SET_SELECTED_PERSONA", persona: matchedPersona });
      }
      const matchedSubject =
        item.subjectKey ||
        Object.entries(SUBJECTS).find(([, label]) => label === item.subject)?.[0] ||
        "";
      if (matchedSubject) {
        dispatch({ type: "SET_SUBJECT", subject: matchedSubject });
      }
      dispatch({ type: "SET_CONTENT", content: item.content });
      dispatch({ type: "SET_RESULT", result: item.result });
      dispatch({ type: "SET_VIEW", view: "personas" });
    },
    [state.personas],
  );
  const handleDeleteHistory = useCallback(
    (i: number) => {
      const snapshot = state.history;
      dispatch({ type: "DELETE_HISTORY", index: i });
      const locale = state.settings.interfaceLanguage || "pt-BR";
      toast(tStandalone("history.deletedToast", locale), "info", {
        label: tStandalone("history.undo", locale),
        onClick: () => dispatch({ type: "SET_HISTORY", history: snapshot }),
      });
    },
    [state.history, state.settings.interfaceLanguage],
  );
  const handleClearHistory = useCallback(() => dispatch({ type: "CLEAR_HISTORY" }), []);
  const resultSaved = useMemo(
    () => !!state.result && state.history.some((h) => h.result === state.result),
    [state.result, state.history],
  );

  return (
    <I18nProvider locale={state.settings.interfaceLanguage}>
      <a href="#main-content" className="pbl-skip-link">
        {tStandalone("a11y.skipToContent", state.settings.interfaceLanguage)}
      </a>
      <ToastContainer />
      <Sidebar
        view={state.view}
        setView={handleSetView}
        aiMode={state.settings.mode}
      />
      <main
        id="main-content"
        tabIndex={-1}
        ref={mainRef}
        className={`flex-1 min-w-0 h-full pt-[72px] md:pt-7 px-4 sm:px-6 lg:px-8 pb-6 bg-bg outline-none ${
          state.view === "manager"
            ? "flex flex-col overflow-hidden"
            : state.view === "personas"
              ? "overflow-x-hidden overflow-y-auto lg:overflow-y-hidden"
              : "overflow-x-hidden overflow-y-auto"
        }`}
      >
        <div
          className={
            state.view === "personas"
              ? "lg:h-full max-w-[1680px] mx-auto w-full"
              : state.view === "manager"
                ? "flex-1 min-h-0 flex flex-col max-w-[980px] mx-auto w-full"
                : "max-w-[980px] mx-auto w-full"
          }
        >
          {state.view === "home" && (
            <HomeView
              personaCount={state.personas.length}
              history={state.history}
              settings={state.settings}
              onNewAdaptation={handleNewAdaptation}
              onLoadHistory={handleLoadHistory}
              onDeleteHistory={handleDeleteHistory}
              onNavigate={handleSetView}
            />
          )}
          {state.view === "personas" && (
            <DashboardView
              personas={state.personas}
              selectedPersona={state.selectedPersona}
              favorites={state.favorites}
              content={state.content}
              subject={state.subject}
              difficulty={state.difficulty}
              result={state.result}
              generating={state.generating}
              settings={state.settings}
              loadingPersonas={loadingPersonas}
              onSelectPersona={handleSelectPersona}
              onToggleFavorite={handleToggleFavorite}
              onContentChange={handleContentChange}
              onSubjectChange={handleSubjectChange}
              onDifficultyChange={handleDifficultyChange}
              onSettingsChange={handlePatchSettings}
              onGenerate={handleGenerate}
              onCancelGenerate={handleCancelGenerate}
              onSaveHistory={handleSaveHistory}
              resultSaved={resultSaved}
              onExport={async (format) => {
                try {
                  const forceExamHtml = format === "pdf" || (state.settings.outputFormat === "exam" && format === "html");
                  let content: string;
                  let mime = "text/plain";
                  let ext = format;

                  if (forceExamHtml) {
                    const subjectLabel = SUBJECTS[state.subject] || state.subject;
                    const personaName = state.selectedPersona?.meta?.display_name || "";
                    const locale = state.settings.interfaceLanguage || "pt-BR";
                    content = buildExamHtml(state.result, subjectLabel, personaName, locale, {
                      adaptedActivity: tStandalone("exam.adaptedActivity", locale),
                      nameField: tStandalone("exam.nameField", locale),
                      teacherField: tStandalone("exam.teacherField", locale),
                      classField: tStandalone("exam.classField", locale),
                      dateField: tStandalone("exam.dateField", locale),
                      valueField: tStandalone("exam.valueField", locale),
                      footer: tStandalone("exam.footer", locale),
                      htmlTitle: tStandalone("exam.htmlTitle", locale),
                    });
                    mime = "text/html";
                    ext = "html";
                  } else if (state.settings.outputFormat === "exam") {
                    content = wrapExamContentWithHeader(state.result);
                  } else {
                    content = state.result;
                  }

                  if (format === "pdf") {
                    const printWindow = window.open("", "_blank");
                    if (!printWindow) {
                      toast(
                        tStandalone("export.popupBlocked", state.settings.interfaceLanguage || "pt-BR") ||
                          "Pop-up bloqueado. Permita pop-ups para imprimir o PDF.",
                        "error",
                      );
                      return;
                    }
                    printWindow.document.write(content);
                    printWindow.document.close();
                    printWindow.focus();
                    setTimeout(() => {
                      printWindow.print();
                      printWindow.close();
                    }, 300);
                  } else if (forceExamHtml) {
                    const blob = new Blob([content], { type: mime });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `adaptacao-pbl.${ext}`;
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  } else {
                    await service.exportFile(content, format, `adaptacao.${format}`);
                  }
                } catch (err) {
                  console.error("[PBL] Export error:", err);
                }
              }}
              onImportFile={handleImportFile}
            />
          )}
          {state.view === "history" && (
            <HistoryView
              history={state.history}
              onLoadHistory={handleLoadHistory}
              onDeleteHistory={handleDeleteHistory}
              onClearHistory={handleClearHistory}
              onNewAdaptation={handleNewAdaptation}
              onExport={async (content, format) => {
                try {
                  await service.exportFile(
                    content,
                    format,
                    `adaptacao.${format}`,
                  );
                } catch (err) {
                  console.error("[PBL] Export error:", err);
                }
              }}
            />
          )}
          {state.view === "manager" && (
            <ManagerView
              personas={state.personas}
              setPersonas={(p) =>
                dispatch({
                  type: "SET_PERSONAS",
                  personas: typeof p === "function" ? p(state.personas) : p,
                })
              }
              selectedPersona={state.selectedPersona}
              setSelectedPersona={(p) =>
                dispatch({
                  type: "SET_SELECTED_PERSONA",
                  persona:
                    typeof p === "function" ? p(state.selectedPersona) : p,
                })
              }
            />
          )}
          {state.view === "settings" && (
            <SettingsView
              settings={state.settings}
              onSave={saveSettings}
              history={state.history}
              onDeleteHistory={handleDeleteHistory}
              onClearHistory={handleClearHistory}
              onDeleteApiKey={() => service.deleteApiKey?.().catch((e: unknown) => console.warn("[PBL] Falha ao limpar API key:", e))}
              onListModels={handleListModels}
              onTestConnection={handleTestConnection}
            />
          )}
        </div>
        <ScrollToTopButton parentRef={mainRef} />
      </main>
    </I18nProvider>
  );
}

function ScrollToTopButton({
  parentRef,
}: {
  parentRef: RefObject<HTMLElement | null>;
}) {
  const [visible, setVisible] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    const el = parentRef.current;
    function onScroll() {
      const mainScroll = el ? el.scrollTop : 0;
      const winScroll = window.scrollY || document.documentElement.scrollTop;
      setVisible(mainScroll > 300 || winScroll > 300);
    }
    if (el) el.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (el) el.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, [parentRef]);

  function scrollToTop() {
    const el = parentRef.current;
    if (el && el.scrollTop > 0) {
      el.scrollTo({ top: 0, behavior: "smooth" });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <button
      onClick={scrollToTop}
      aria-label={t("a11y.backToTop")}
      className={`fixed bottom-6 right-6 z-40 w-10 h-10 rounded-full bg-bg-2 border border-border text-txt flex items-center justify-center shadow-[0_6px_20px_rgba(0,0,0,0.35)] hover:bg-bg-3 hover:border-border-strong transition-all duration-200 cursor-pointer ${
        visible
          ? "opacity-100 translate-y-0"
          : "opacity-0 translate-y-4 pointer-events-none"
      }`}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M18 15l-6-6-6 6" />
      </svg>
    </button>
  );
}
