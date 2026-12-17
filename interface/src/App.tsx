/**
 * @module App
 * @description Componente raiz da aplicação PBL (PROMETHEUS · BRIDGE · LEARN).
 *
 * Usa `useReducer` com o `appReducer` compartilhado para gerenciar
 * todo o estado da aplicação via dispatch de ações tipadas.
 *
 * ## Arquitetura de Estado
 *
 * O estado é centralizado num único `useReducer`:
 * - **Navegação**: `view` - qual tela está ativa
 * - **Personas**: `personas`, `selectedPersona` - catálogo e seleção
 * - **Conteúdo**: `content`, `subject`, `difficulty` - input do professor
 * - **Resultado**: `result`, `fullPrompt`, `generating` - output da IA
 * - **Persistência**: `settings`, `history`, `favorites` - via localStorage
 * - **Conectividade**: `ollamaOnline` - status do servidor Ollama local
 *
 * ## Hooks Extraídos
 *
 * A lógica de negócio foi extraída para hooks dedicados:
 * - `useGenerate` - chamada IA + timeout + abort
 * - `useExport` - exportar conteúdo em diversos formatos
 * - `useImportFile` - importar documentos e imagens (OCR)
 */

import { useReducer, useEffect, useCallback, useMemo, useRef, useState } from "react";
import { invoke } from "./lib/tauri";
import { SUBJECTS, applyTheme, type Persona, type Settings, type HistoryItem, type View } from "@pbl/shared/constants";
import type { ConnectionTestResult, ProviderModel } from "@pbl/shared/models";
import { wrapExamContentWithHeader } from "@pbl/shared/examTemplate";
import {
  appReducer,
  createInitialState,
  persistSettings,
  persistHistory,
  persistFavorites,
} from "@pbl/shared/appReducer";
import { useGenerate } from "./hooks/useGenerate";
import { useExport } from "./hooks/useExport";
import { useImportFile } from "./hooks/useImportFile";
import Sidebar from "./components/Sidebar";
import DashboardView from "@pbl/shared/components/views/DashboardView";
import HomeView from "@pbl/shared/components/views/HomeView";
import HistoryView from "@pbl/shared/components/views/HistoryView";
import ManagerView from "./components/DesktopManagerWrapper";
import SettingsView from "@pbl/shared/components/views/SettingsView";
import UpdateChecker from "./components/UpdateChecker";
import ToastContainer, { toast } from "@pbl/shared/components/Toast";
import { I18nProvider, t as tStandalone } from "@pbl/shared/i18n";

export default function App() {
  const [state, dispatch] = useReducer(appReducer, undefined, createInitialState);
  const [loadingPersonas, setLoadingPersonas] = useState(true);

  const hasCheckedOnlineRef = useRef(false);

  // ── Hooks de lógica de negócio ──
  const { handleGenerate, handleCancelGenerate } = useGenerate({
    selectedPersona: state.selectedPersona,
    content: state.content,
    subject: state.subject,
    difficulty: state.difficulty,
    settings: state.settings,
    dispatch,
  });

  const { handleExport } = useExport();

  const { handleImportFile } = useImportFile({
    settings: state.settings,
    dispatch,
  });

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
    invoke<Persona[]>("load_personas")
      .then((raw) => {
        if (raw && Array.isArray(raw)) {
          const personas = raw.map((p) => ({ ...p, _source: p._source || "embedded" }));
          dispatch({ type: "SET_PERSONAS", personas });
          // Auto-select first persona alphabetically
          const sorted = [...personas].sort((a, b) =>
            (a.meta?.display_name || "").localeCompare(b.meta?.display_name || ""),
          );
          if (sorted.length > 0) {
            dispatch({ type: "SET_SELECTED_PERSONA", persona: sorted[0] });
          }
        }
      })
      .catch((e) => console.error("[PBL] Falha ao carregar personas:", e))
      .finally(() => setLoadingPersonas(false));

    invoke<string>("get_api_key")
      .then((key) => {
        if (key) dispatch({ type: "PATCH_SETTINGS", partial: { apiKey: key } });
      })
      .catch((e) => console.error("[PBL] Falha ao carregar API key:", e));
  }, []);

  // ── Verificação de saúde do Ollama (re-executa quando ollamaUrl muda) ──
  useEffect(() => {
    invoke<boolean>("check_ollama", { ollamaUrl: settings.ollamaUrl || undefined })
      .then((v) => {
        if (typeof v === "boolean") dispatch({ type: "SET_OLLAMA_ONLINE", online: v });
      })
      .catch(() => dispatch({ type: "SET_OLLAMA_ONLINE", online: false }));
  }, [settings.ollamaUrl]);

  // ── Atualização online de personas (uma vez) ──
  useEffect(() => {
    if (state.personas.length === 0 || hasCheckedOnlineRef.current) return;
    hasCheckedOnlineRef.current = true;

    invoke<Persona[]>("update_personas_online")
      .then((novas) => {
        if (novas && novas.length > 0) {
          dispatch({ type: "MERGE_PERSONAS", newPersonas: novas });
        }
      })
      .catch((e) => console.error("[PBL] Falha ao atualizar personas:", e));
  }, [state.personas.length]);

  // ── Handlers ──

  const saveSettings = useCallback((s: Settings) => {
    dispatch({ type: "SET_SETTINGS", settings: s });
    if (s.apiKey !== undefined) {
      invoke("save_api_key", { apiKey: s.apiKey }).catch((e) =>
        console.error("[PBL] Falha ao salvar API key:", e),
      );
    }
    if (s.mode === "offline") {
      invoke<boolean>("check_ollama", { ollamaUrl: s.ollamaUrl || undefined })
        .then((v) => dispatch({ type: "SET_OLLAMA_ONLINE", online: !!v }))
        .catch((e) => console.error("[PBL] Falha ao checar Ollama:", e));
    }
  }, []);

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
        now.toLocaleString(settings.interfaceLanguage || "pt-BR", {
          day: "2-digit", month: "2-digit", year: "numeric",
          hour: "2-digit", minute: "2-digit",
        }),
    };
    dispatch({ type: "ADD_HISTORY", item });
  }, [state.selectedPersona, state.subject, state.content, state.result, settings.interfaceLanguage]);

  // ── Callbacks estáveis (impedem re-render em cascata no Sidebar e PersonaSelectorPanel) ──
  const handleListModels = useCallback(
    (provider: string, apiKey: string, ollamaUrl?: string) =>
      invoke<ProviderModel[]>("list_models", {
        provider,
        apiKey,
        ollamaUrl: ollamaUrl || undefined,
      }),
    [],
  );

  const handleTestConnection = useCallback(
    (params: {
      mode: "offline" | "online";
      provider: string;
      apiKey: string;
      model: string;
      ollamaUrl?: string;
    }) =>
      invoke<ConnectionTestResult>("test_ai_connection", {
        mode: params.mode,
        provider: params.provider,
        apiKey: params.apiKey,
        model: params.model,
        ollamaUrl: params.ollamaUrl || undefined,
      }),
    [],
  );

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
      const locale = settings.interfaceLanguage || "pt-BR";
      toast(tStandalone("history.deletedToast", locale), "info", {
        label: tStandalone("history.undo", locale),
        onClick: () => dispatch({ type: "SET_HISTORY", history: snapshot }),
      });
    },
    [state.history, settings.interfaceLanguage],
  );
  const handleClearHistory = useCallback(() => dispatch({ type: "CLEAR_HISTORY" }), []);
  const handleDashboardExport = useCallback(
    (format: string) => {
      const forceHeader = format === "pdf" || state.settings.outputFormat === "exam";
      const content = forceHeader
        ? wrapExamContentWithHeader(state.result)
        : state.result;
      handleExport(content, format);
    },
    [state.result, state.settings.outputFormat, handleExport],
  );
  const resultSaved = useMemo(
    () => !!state.result && state.history.some((h) => h.result === state.result),
    [state.result, state.history],
  );

  return (
    <I18nProvider locale={state.settings.interfaceLanguage}>
      <a href="#main-content" className="pbl-skip-link">
        {tStandalone("a11y.skipToContent", state.settings.interfaceLanguage)}
      </a>
      <UpdateChecker />
      <ToastContainer />
      <Sidebar
        view={state.view}
        setView={handleSetView}
        ollamaOnline={state.ollamaOnline}
        aiMode={state.settings.mode}
      />
      <main
        id="main-content"
        tabIndex={-1}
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
              avatarBase="/avatars"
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
              onExport={handleDashboardExport}
              onImportFile={handleImportFile}
            />
          )}
          {state.view === "history" && (
            <HistoryView
              history={state.history}
              onLoadHistory={handleLoadHistory}
              onDeleteHistory={handleDeleteHistory}
              onClearHistory={handleClearHistory}
              onExport={handleExport}
              onNewAdaptation={handleNewAdaptation}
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
                  persona: typeof p === "function" ? p(state.selectedPersona) : p,
                })
              }
            />
          )}
          {state.view === "settings" && (
            <SettingsView
              settings={state.settings}
              ollamaOnline={state.ollamaOnline}
              onSave={saveSettings}
              history={state.history}
              onDeleteHistory={(i) => dispatch({ type: "DELETE_HISTORY", index: i })}
              onClearHistory={() => dispatch({ type: "CLEAR_HISTORY" })}
              onDeleteApiKey={() => invoke("delete_api_key").catch((e) => console.error("[PBL] Falha ao limpar API key:", e))}
              onListModels={handleListModels}
              onTestConnection={handleTestConnection}
              onDownloadLogs={() => {
                invoke<string>("export_app_logs").then(content => {
                  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "PBL_Error_Log.txt";
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                }).catch(e => {
                  console.error("[PBL] Falha ao extrair log de erro:", e);
                  toast(`Não foi possível gerar ou baixar o log: ${e}`, "error");
                });
              }}
              /* TODO: Ativar este botão após configurar o Worker da Cloudflare
              onSendLogs={() => {
                invoke<string>("export_app_logs").then(async (logContent) => {
                  try {
                    const res = await fetch(LOG_REPORT_ENDPOINT, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        log: logContent,
                        appVersion: (globalThis as unknown as Record<string, string>).__APP_VERSION__ ?? "0.2.0",
                        platform: "Desktop",
                      }),
                    });
                    const data = await res.json();
                    if (data.success) {
                      alert("✅ " + data.message);
                    } else {
                      alert("❌ Falha ao enviar: " + (data.error || "Erro desconhecido"));
                    }
                  } catch (err) {
                    console.error("[PBL] Falha ao enviar log:", err);
                    alert("❌ Não foi possível conectar ao servidor de suporte. Verifique sua internet e tente novamente.");
                  }
                }).catch(e => {
                  console.error("[PBL] Falha ao extrair log:", e);
                  alert("❌ Não foi possível extrair o log do aplicativo.");
                });
              }}
              */
              platform="Desktop"
            />
          )}
        </div>
      </main>
    </I18nProvider>
  );
}
