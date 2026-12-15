/**
 * @module SettingsView
 * @description Tela de configurações do PBL organizada em 3 abas enxutas:
 * - **Geral**: Tema, idioma da interface e formato/idioma padrão das atividades
 * - **Inteligência Artificial**: Modo (Manual grátis, Nuvem, Local) e credenciais com aviso de privacidade
 * - **Dados e Sobre**: Resumo do histórico (sem duplicar a tela de Histórico), suporte, sobre e reset
 *
 * Barra fixa inferior aparece sempre que houver alterações pendentes para evitar perda acidental.
 */

import { memo, useState, useEffect, useMemo, useId, useRef } from "react";
import {
  APP_VERSION,
  MODEL_PLACEHOLDERS,
  OUTPUT_LANGUAGES,
  getOutputFormats,
  applyTheme,
  type ThemeMode,
  type Settings,
  type HistoryItem,
} from "@pbl/shared/constants";
import {
  MIN_API_KEY_LENGTH_FOR_DISCOVERY,
  clearCachedModels,
  detectProviderFromApiKey,
  getCachedModels,
  getFallbackModels,
  isAuthErrorMessage,
  normalizeAndFilterModels,
  providerRequiresApiKeyForModels,
  setCachedModels,
  type ConnectionTestResult,
  type ModelListSource,
  type ProviderModel,
} from "@pbl/shared/models";
import Icon from "@pbl/shared/components/Icon";
import Select from "@pbl/shared/components/Select";
import ModelPicker from "@pbl/shared/components/ModelPicker";
import ConfirmDialog from "@pbl/shared/components/ConfirmDialog";
import { toast } from "@pbl/shared/components/Toast";
import { getStorage } from "@pbl/shared/storage";
import { useI18n, INTERFACE_LANGUAGES } from "@pbl/shared/i18n";

interface Props {
  settings: Settings;
  ollamaOnline?: boolean;
  onSave: (s: Settings) => void;
  history: HistoryItem[];
  onDeleteHistory: (index: number) => void;
  onClearHistory: () => void;
  onDeleteApiKey?: () => void;
  onDownloadLogs?: () => void;
  onListModels?: (
    provider: string,
    apiKey: string,
    ollamaUrl?: string,
  ) => Promise<ProviderModel[]>;
  onTestConnection?: (params: {
    mode: "offline" | "online";
    provider: string;
    apiKey: string;
    model: string;
    ollamaUrl?: string;
  }) => Promise<ConnectionTestResult>;
  platform?: "Web" | "Desktop";
}

type SettingsTab = "general" | "ai" | "data";
type ModelFetchStatus = "idle" | "loading" | "ready" | "auth-error" | "error";
type TestConnectionState =
  | { status: "idle" }
  | { status: "testing" }
  | { status: "success"; result: ConnectionTestResult }
  | { status: "error"; message: string };

const INPUT_CLASS =
  "pbl-field h-10 bg-bg border border-border rounded-sm text-txt placeholder:text-txt-3 text-[13px] px-3.5";

export default memo(function SettingsView({
  settings,
  ollamaOnline,
  onSave,
  history,
  onClearHistory,
  onDeleteApiKey,
  onDownloadLogs,
  onListModels,
  onTestConnection,
  platform = "Web",
}: Props) {
  const [activeTab, setActiveTab] = useState<SettingsTab>("general");
  const [local, setLocal] = useState<Settings>({ ...settings });
  const [showApiKey, setShowApiKey] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<ProviderModel[]>(() =>
    getFallbackModels(settings.provider),
  );
  const [modelSource, setModelSource] = useState<ModelListSource>("fallback");
  const [modelStatus, setModelStatus] = useState<ModelFetchStatus>("idle");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [ollamaModels, setOllamaModels] = useState<ProviderModel[]>([]);
  const [ollamaLoading, setOllamaLoading] = useState(false);
  const [ollamaRefreshNonce, setOllamaRefreshNonce] = useState(0);
  const [testState, setTestState] = useState<TestConnectionState>({ status: "idle" });
  const { t } = useI18n();

  const langId = useId();
  const outLangId = useId();
  const outFmtId = useId();
  const providerId = useId();
  const modelId = useId();
  const apiKeyId = useId();
  const ollamaModelId = useId();
  const ollamaUrlId = useId();
  const tabBaseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const prevSettingsRef = useRef<Settings>(settings);
  const modelsByProviderRef = useRef<Record<string, string>>({
    [settings.provider]: settings.model,
  });
  const forceCloudRefreshRef = useRef(false);
  const forceOllamaRefreshRef = useRef(false);

  useEffect(() => {
    const prevProp = prevSettingsRef.current;
    prevSettingsRef.current = settings;
    setLocal((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(settings) as (keyof Settings)[]) {
        if (settings[key] !== prevProp[key]) {
          // Only sync fields that actually changed externally (preserves unsaved drafts)
          if (key === "apiKey" && prev.apiKey && prev.apiKey !== prevProp.apiKey) {
            continue;
          }
          (next as Record<string, unknown>)[key] = settings[key];
        }
      }
      return next;
    });
  }, [settings]);

  const hasUnsavedChanges = useMemo(
    () =>
      local.mode !== settings.mode ||
      local.provider !== settings.provider ||
      local.model !== settings.model ||
      local.ollamaModel !== settings.ollamaModel ||
      local.ollamaUrl !== settings.ollamaUrl ||
      local.apiKey !== settings.apiKey ||
      local.outputLanguage !== settings.outputLanguage ||
      local.outputFormat !== settings.outputFormat,
    [local, settings],
  );

  function update(partial: Partial<Settings>) {
    setLocal((s) => ({ ...s, ...partial }));
  }

  function handleProviderChange(nextProvider: string) {
    modelsByProviderRef.current[local.provider] = local.model;
    const remembered = modelsByProviderRef.current[nextProvider];
    const nextModel =
      remembered !== undefined
        ? remembered
        : MODEL_PLACEHOLDERS[nextProvider] || "";
    update({ provider: nextProvider, model: nextModel });
  }

  // ── Descoberta automática de modelos na nuvem (debounced + cache) ──
  useEffect(() => {
    const provider = local.provider;
    const trimmedKey = local.apiKey.trim();
    const forceRefresh = forceCloudRefreshRef.current;
    forceCloudRefreshRef.current = false;

    if (activeTab !== "ai" || local.mode !== "online" || !onListModels) {
      setDiscoveredModels(getFallbackModels(provider));
      setModelSource("fallback");
      setModelStatus("idle");
      return;
    }

    if (
      providerRequiresApiKeyForModels(provider) &&
      trimmedKey.length < MIN_API_KEY_LENGTH_FOR_DISCOVERY
    ) {
      setDiscoveredModels(getFallbackModels(provider));
      setModelSource("fallback");
      setModelStatus("idle");
      return;
    }

    if (!forceRefresh) {
      const cached = getCachedModels(provider, trimmedKey);
      if (cached) {
        setDiscoveredModels(cached.models);
        setModelSource("cache");
        setModelStatus("ready");
        return;
      }
    }

    // Troca imediata para fallback do provedor atual enquanto carrega
    setDiscoveredModels(getFallbackModels(provider));
    setModelSource("fallback");

    let cancelled = false;
    const delayMs =
      forceRefresh || (!providerRequiresApiKeyForModels(provider) && !trimmedKey)
        ? 0
        : 650;

    const timer = setTimeout(() => {
      if (cancelled) return;
      setModelStatus("loading");

      onListModels(provider, trimmedKey)
        .then((raw) => {
          if (cancelled) return;
          const normalized = normalizeAndFilterModels(provider, raw);
          if (normalized.length > 0) {
            setCachedModels(provider, trimmedKey, normalized);
            setDiscoveredModels(normalized);
            setModelSource("api");
          } else {
            setDiscoveredModels(getFallbackModels(provider));
            setModelSource("fallback");
          }
          setModelStatus("ready");
        })
        .catch((err) => {
          if (cancelled) return;
          setDiscoveredModels(getFallbackModels(provider));
          setModelSource("fallback");
          setModelStatus(isAuthErrorMessage(err) ? "auth-error" : "error");
        });
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeTab,
    local.mode,
    local.provider,
    local.apiKey,
    onListModels,
    refreshNonce,
  ]);

  // ── Descoberta de modelos locais instalados no Ollama (/api/tags) ──
  useEffect(() => {
    const forceRefresh = forceOllamaRefreshRef.current;
    forceOllamaRefreshRef.current = false;

    if (
      activeTab !== "ai" ||
      local.mode !== "offline" ||
      !ollamaOnline ||
      !onListModels
    ) {
      return;
    }

    const urlKey = local.ollamaUrl.trim() || "http://localhost:11434";
    if (!forceRefresh) {
      const cached = getCachedModels("ollama", urlKey);
      if (cached) {
        setOllamaModels(cached.models);
        return;
      }
    }

    let cancelled = false;
    const delayMs = forceRefresh ? 0 : 350;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setOllamaLoading(true);
      onListModels("ollama", "", urlKey)
        .then((raw) => {
          if (cancelled) return;
          const normalized = normalizeAndFilterModels("ollama", raw);
          setCachedModels("ollama", urlKey, normalized);
          setOllamaModels(normalized);
        })
        .catch(() => {
          if (!cancelled) setOllamaModels([]);
        })
        .finally(() => {
          if (!cancelled) setOllamaLoading(false);
        });
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    activeTab,
    local.mode,
    local.ollamaUrl,
    ollamaOnline,
    onListModels,
    ollamaRefreshNonce,
  ]);

  const providerLabels: Record<string, string> = useMemo(
    () => ({
      openai: t("settings.providerOpenAI"),
      anthropic: t("settings.providerAnthropic"),
      openrouter: t("settings.providerOpenRouter"),
      groq: t("settings.providerGroq"),
      gemini: t("settings.providerGemini"),
    }),
    [t],
  );

  const detectedProvider = useMemo(
    () => detectProviderFromApiKey(local.apiKey),
    [local.apiKey],
  );

  const canRefreshCloud =
    Boolean(onListModels) &&
    (!providerRequiresApiKeyForModels(local.provider) ||
      local.apiKey.trim().length >= MIN_API_KEY_LENGTH_FOR_DISCOVERY);

  function handleManualRefreshCloud() {
    clearCachedModels(local.provider);
    forceCloudRefreshRef.current = true;
    setRefreshNonce((n) => n + 1);
  }

  function handleManualRefreshOllama() {
    clearCachedModels("ollama");
    forceOllamaRefreshRef.current = true;
    setOllamaRefreshNonce((n) => n + 1);
  }

  // Limpa resultado do teste anterior quando parâmetros de conexão mudam
  useEffect(() => {
    setTestState({ status: "idle" });
  }, [
    local.mode,
    local.provider,
    local.model,
    local.apiKey,
    local.ollamaModel,
    local.ollamaUrl,
  ]);

  async function handleRunConnectionTest(mode: "offline" | "online") {
    if (!onTestConnection || testState.status === "testing") return;
    setTestState({ status: "testing" });
    try {
      const result = await onTestConnection({
        mode,
        provider: mode === "offline" ? "ollama" : local.provider,
        apiKey: mode === "offline" ? "" : local.apiKey.trim(),
        model: mode === "offline" ? local.ollamaModel.trim() : local.model.trim(),
        ollamaUrl: mode === "offline" ? local.ollamaUrl.trim() : undefined,
      });
      setTestState({ status: "success", result });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : String(err || t("errors.unknownError"));
      setTestState({ status: "error", message: msg });
    }
  }

  function save() {
    onSave(local);
    toast(t("settings.saved"), "success");
  }

  function discard() {
    setLocal({ ...settings });
  }

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: "general", label: t("settings.tabGeneral") },
    { id: "ai", label: t("settings.tabAi") },
    { id: "data", label: t("settings.tabData") },
  ];

  const modes: { value: Settings["mode"]; title: string; desc: string }[] = [
    {
      value: "manual",
      title: t("settings.manual"),
      desc: t("settings.manualDesc"),
    },
    {
      value: "online",
      title: t("settings.online"),
      desc: t("settings.onlineDesc"),
    },
    {
      value: "offline",
      title: t("settings.offline"),
      desc:
        ollamaOnline !== undefined
          ? t("settings.offlineDesc")
          : t("settings.offlineDesktopOnly"),
    },
  ];

  return (
    <section className="space-y-6 pb-20">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-border">
        <div>
          <h1 className="text-[26px] sm:text-[30px] font-semibold tracking-[-0.03em] text-txt leading-tight">
            {t("settings.title")}
          </h1>
          <p className="text-[14px] text-txt-2 mt-1.5">
            {t("settings.subtitle")}
          </p>
        </div>

        {!hasUnsavedChanges && (
          <button
            type="button"
            onClick={save}
            className="pbl-btn-secondary h-10 px-4 text-[13px] w-full sm:w-auto shrink-0"
          >
            <Icon name="save" size={14} /> {t("settings.save")}
          </button>
        )}
      </header>

      {/* Tabs navigation — wraps cleanly at 320px with WAI-ARIA arrow key support */}
      <div
        role="tablist"
        aria-label={t("settings.title")}
        className="flex flex-wrap items-center gap-1 p-1 bg-bg-2 border border-border rounded-sm"
      >
        {tabs.map((tab, idx) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`${tabBaseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`${tabBaseId}-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") {
                  e.preventDefault();
                  const next = (idx + 1) % tabs.length;
                  setActiveTab(tabs[next].id);
                  tabRefs.current[next]?.focus();
                } else if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  const prev = (idx - 1 + tabs.length) % tabs.length;
                  setActiveTab(tabs[prev].id);
                  tabRefs.current[prev]?.focus();
                } else if (e.key === "Home") {
                  e.preventDefault();
                  setActiveTab(tabs[0].id);
                  tabRefs.current[0]?.focus();
                } else if (e.key === "End") {
                  e.preventDefault();
                  setActiveTab(tabs[tabs.length - 1].id);
                  tabRefs.current[tabs.length - 1]?.focus();
                }
              }}
              className={`flex-1 sm:flex-none px-3 sm:px-4 py-2 rounded-[6px] text-[12px] sm:text-[13px] font-medium whitespace-nowrap transition-colors ${
                active
                  ? "bg-bg-3 text-txt border border-border-strong"
                  : "text-txt-2 hover:text-txt border border-transparent"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ── Tab 1: Geral ── */}
      {activeTab === "general" && (
        <div
          id={`${tabBaseId}-panel-general`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-general`}
          className="space-y-5"
        >
          {/* Aparência e Idioma */}
          <div className="bg-bg-2 border border-border rounded p-5 sm:p-6 divide-y divide-border">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-5">
              <div>
                <h2 className="text-[14px] font-semibold text-txt">
                  {t("settings.theme")}
                </h2>
              </div>
              <div
                role="radiogroup"
                aria-label={t("settings.theme")}
                className="grid grid-cols-3 gap-1 p-1 bg-bg border border-border rounded-sm w-full sm:w-auto"
              >
                {(
                  [
                    { value: "dark", label: t("settings.themeDark"), icon: "moon" },
                    { value: "light", label: t("settings.themeLight"), icon: "sun" },
                    { value: "system", label: t("settings.themeSystem"), icon: "monitor" },
                  ] as { value: ThemeMode; label: string; icon: string }[]
                ).map((opt) => {
                  const active = (local.theme ?? "dark") === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => {
                        update({ theme: opt.value });
                        applyTheme(opt.value);
                        onSave({ ...settings, theme: opt.value });
                      }}
                      className={`inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-[6px] text-[12px] font-medium transition-colors min-w-0 ${
                        active
                          ? "bg-bg-3 text-txt border border-border-strong"
                          : "text-txt-2 hover:text-txt border border-transparent"
                      }`}
                    >
                      <Icon
                        name={opt.icon}
                        size={13}
                        className={active ? "text-accent shrink-0" : "text-txt-3 shrink-0"}
                      />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pt-5">
              <label
                htmlFor={langId}
                className="text-[14px] font-semibold text-txt"
              >
                {t("settings.interfaceLanguage")}
              </label>
              <div className="w-full sm:w-[220px]">
                <Select
                  id={langId}
                  value={local.interfaceLanguage}
                  ariaLabel={t("settings.interfaceLanguage")}
                  onChange={(lang) => {
                    update({ interfaceLanguage: lang });
                    onSave({ ...settings, interfaceLanguage: lang });
                  }}
                  options={Object.entries(INTERFACE_LANGUAGES).map(([k, v]) => ({
                    value: k,
                    label: v,
                  }))}
                />
              </div>
            </div>
          </div>

          {/* Padrão das atividades geradas */}
          <div className="bg-bg-2 border border-border rounded p-5 sm:p-6">
            <h2 className="text-[14px] font-semibold text-txt mb-4">
              {t("settings.output")}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={outLangId}
                  className="text-[12px] text-txt-2 font-medium"
                >
                  {t("settings.outputLanguage")}
                </label>
                <Select
                  id={outLangId}
                  value={local.outputLanguage}
                  ariaLabel={t("settings.outputLanguage")}
                  onChange={(outputLanguage) => update({ outputLanguage })}
                  options={Object.entries(OUTPUT_LANGUAGES).map(([k, v]) => ({
                    value: k,
                    label: v,
                  }))}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={outFmtId}
                  className="text-[12px] text-txt-2 font-medium"
                >
                  {t("settings.outputFormat")}
                </label>
                <Select
                  id={outFmtId}
                  value={local.outputFormat}
                  ariaLabel={t("settings.outputFormat")}
                  onChange={(outputFormat) => update({ outputFormat })}
                  options={Object.entries(getOutputFormats(t)).map(([k, v]) => ({
                    value: k,
                    label: v,
                  }))}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Tab 2: Inteligência Artificial ── */}
      {activeTab === "ai" && (
        <div
          id={`${tabBaseId}-panel-ai`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-ai`}
          className="space-y-5"
        >
          <div className="bg-bg-2 border border-border rounded p-5 sm:p-6">
            <h2 className="text-[14px] font-semibold text-txt mb-4">
              {t("settings.aiMode")}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {modes.map((m) => {
                const disabled =
                  m.value === "offline" && ollamaOnline === undefined;
                const selected = local.mode === m.value && !disabled;
                return (
                  <label
                    key={m.value}
                    className={`flex flex-col gap-2 p-4 rounded-sm border transition-colors ${
                      disabled
                        ? "border-border opacity-45 cursor-not-allowed bg-bg/40"
                        : "cursor-pointer"
                    } ${
                      selected
                        ? "border-accent bg-bg-3"
                        : !disabled
                          ? "border-border bg-bg hover:border-border-strong"
                          : ""
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <input
                          type="radio"
                          name="mode"
                          value={m.value}
                          checked={local.mode === m.value}
                          onChange={() => {
                            if (!disabled) update({ mode: m.value });
                          }}
                          disabled={disabled}
                          className="accent-accent mt-0.5"
                        />
                        <strong className="text-[13px] font-semibold text-txt leading-snug">
                          {m.title}
                        </strong>
                      </div>
                      {disabled && (
                        <span className="text-[11px] text-gold px-1.5 py-0.5 rounded-sm bg-bg-3 border border-border shrink-0">
                          {t("settings.desktopOnly")}
                        </span>
                      )}
                    </div>
                    <small className="text-[12px] text-txt-2 leading-relaxed">
                      {m.desc}
                    </small>
                  </label>
                );
              })}
            </div>
          </div>

          {local.mode === "offline" && ollamaOnline !== undefined && (
            <div className="bg-bg-2 border border-border rounded p-5 sm:p-6">
              <h2 className="text-[14px] font-semibold text-txt mb-4">
                {t("settings.ollama")}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-3">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={ollamaModelId}
                      className="text-[12px] text-txt-2 font-medium"
                    >
                      {t("settings.ollamaModel")}
                    </label>
                    {ollamaOnline && onListModels && (
                      <button
                        type="button"
                        onClick={handleManualRefreshOllama}
                        disabled={ollamaLoading}
                        className="inline-flex items-center gap-1 text-[11px] text-txt-3 hover:text-accent transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Icon
                          name="refresh"
                          size={11}
                          className={ollamaLoading ? "animate-spin" : ""}
                        />
                        <span>{t("settings.refreshModels")}</span>
                      </button>
                    )}
                  </div>
                  {ollamaOnline && ollamaModels.length > 0 ? (
                    <ModelPicker
                      id={ollamaModelId}
                      value={local.ollamaModel}
                      models={ollamaModels}
                      onChange={(ollamaModel) => update({ ollamaModel })}
                      placeholder={t("settings.selectModel")}
                      customInputPlaceholder={t("settings.ollamaModelPlaceholder")}
                      ariaLabel={t("settings.ollamaModel")}
                      loading={ollamaLoading}
                    />
                  ) : (
                    <input
                      id={ollamaModelId}
                      value={local.ollamaModel}
                      onChange={(e) => update({ ollamaModel: e.target.value })}
                      placeholder={t("settings.ollamaModelPlaceholder")}
                      className={`${INPUT_CLASS} font-mono`}
                    />
                  )}
                  {ollamaOnline && onListModels && (
                    <p className="text-[11px] text-txt-3">
                      {ollamaLoading
                        ? t("settings.refreshingModels")
                        : ollamaModels.length > 0
                          ? t("settings.modelsStatusOllamaCount", {
                              count: String(ollamaModels.length),
                            })
                          : t("settings.modelsStatusOllamaEmpty")}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={ollamaUrlId}
                    className="text-[12px] text-txt-2 font-medium"
                  >
                    {t("settings.ollamaUrl")}
                  </label>
                  <input
                    id={ollamaUrlId}
                    value={local.ollamaUrl}
                    onChange={(e) => update({ ollamaUrl: e.target.value })}
                    placeholder="http://localhost:11434"
                    className={`${INPUT_CLASS} font-mono`}
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-2 text-[13px] text-txt-2">
                  <span
                    className={`w-2 h-2 rounded-full inline-block ${
                      ollamaOnline ? "bg-ok" : "bg-danger"
                    }`}
                  />
                  <span>
                    {ollamaOnline
                      ? t("settings.ollamaDetected", { url: local.ollamaUrl })
                      : t("settings.ollamaNotDetected")}
                  </span>
                </div>
                {ollamaOnline && onTestConnection && (
                  <button
                    type="button"
                    onClick={() => handleRunConnectionTest("offline")}
                    disabled={testState.status === "testing"}
                    className="pbl-btn-secondary h-9 px-3.5 text-[12px] shrink-0 disabled:opacity-50"
                  >
                    <Icon
                      name={testState.status === "testing" ? "refresh" : "bolt"}
                      size={13}
                      className={testState.status === "testing" ? "animate-spin" : ""}
                    />
                    {testState.status === "testing"
                      ? t("settings.testingConnection")
                      : t("settings.testConnection")}
                  </button>
                )}
              </div>
              {testState.status === "success" && (
                <div
                  role="status"
                  className="mt-3 px-3 py-2 rounded-sm bg-ok/10 border border-ok/30 text-[12px] text-ok flex items-center gap-2"
                >
                  <Icon name="check" size={13} className="shrink-0" />
                  <span>
                    {t("settings.testConnectionSuccess", {
                      model: testState.result.model,
                      ms: String(testState.result.latencyMs),
                    })}
                  </span>
                </div>
              )}
              {testState.status === "error" && (
                <div
                  role="alert"
                  className="mt-3 px-3 py-2 rounded-sm bg-danger/10 border border-danger/30 text-[12px] text-danger flex items-start gap-2"
                >
                  <Icon name="alert-triangle" size={13} className="shrink-0 mt-0.5" />
                  <span>{testState.message}</span>
                </div>
              )}
            </div>
          )}

          {local.mode === "online" && (
            <div className="bg-bg-2 border border-border rounded p-5 sm:p-6 space-y-4">
              <h2 className="text-[14px] font-semibold text-txt">
                {t("settings.providerOnline")}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={providerId}
                    className="text-[12px] text-txt-2 font-medium"
                  >
                    {t("settings.provider")}
                  </label>
                  <Select
                    id={providerId}
                    value={local.provider}
                    ariaLabel={t("settings.provider")}
                    onChange={handleProviderChange}
                    options={[
                      { value: "openai", label: t("settings.providerOpenAI") },
                      {
                        value: "anthropic",
                        label: t("settings.providerAnthropic"),
                      },
                      {
                        value: "openrouter",
                        label: t("settings.providerOpenRouter"),
                      },
                      { value: "groq", label: t("settings.providerGroq") },
                      { value: "gemini", label: t("settings.providerGemini") },
                    ]}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={modelId}
                      className="text-[12px] text-txt-2 font-medium"
                    >
                      {t("settings.model")}
                    </label>
                    {canRefreshCloud && (
                      <button
                        type="button"
                        onClick={handleManualRefreshCloud}
                        disabled={modelStatus === "loading"}
                        className="inline-flex items-center gap-1 text-[11px] text-txt-3 hover:text-accent transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Icon
                          name="refresh"
                          size={11}
                          className={modelStatus === "loading" ? "animate-spin" : ""}
                        />
                        <span>{t("settings.refreshModels")}</span>
                      </button>
                    )}
                  </div>
                  <ModelPicker
                    id={modelId}
                    value={local.model}
                    models={discoveredModels}
                    onChange={(model) => {
                      modelsByProviderRef.current[local.provider] = model;
                      update({ model });
                    }}
                    placeholder={t("settings.selectModel")}
                    customInputPlaceholder={
                      MODEL_PLACEHOLDERS[local.provider] ||
                      t("settings.modelPlaceholder")
                    }
                    ariaLabel={t("settings.model")}
                    loading={modelStatus === "loading"}
                  />
                  {onListModels && (
                    <p
                      className={`text-[11px] flex items-center gap-1.5 ${
                        modelStatus === "auth-error"
                          ? "text-danger"
                          : modelStatus === "error"
                            ? "text-gold"
                            : modelStatus === "ready" && modelSource !== "fallback"
                              ? "text-ok"
                              : "text-txt-3"
                      }`}
                    >
                      {modelStatus === "loading" && (
                        <>
                          <Icon name="refresh" size={11} className="animate-spin shrink-0" />
                          <span>{t("settings.refreshingModels")}</span>
                        </>
                      )}
                      {modelStatus === "ready" && modelSource !== "fallback" && (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-ok shrink-0" />
                          <span>
                            {local.apiKey.trim().length >= MIN_API_KEY_LENGTH_FOR_DISCOVERY &&
                            providerRequiresApiKeyForModels(local.provider)
                              ? t("settings.modelsStatusKeyValid", {
                                  count: String(discoveredModels.length),
                                })
                              : modelSource === "cache"
                                ? t("settings.modelsStatusCacheCount", {
                                    count: String(discoveredModels.length),
                                  })
                                : t("settings.modelsStatusApiCount", {
                                    count: String(discoveredModels.length),
                                  })}
                          </span>
                        </>
                      )}
                      {modelStatus === "auth-error" && (
                        <>
                          <Icon name="alert-triangle" size={11} className="shrink-0" />
                          <span>{t("settings.modelsStatusAuthError")}</span>
                        </>
                      )}
                      {modelStatus === "error" && (
                        <>
                          <Icon name="alert-triangle" size={11} className="shrink-0" />
                          <span>{t("settings.modelsStatusFetchError")}</span>
                        </>
                      )}
                      {modelStatus === "idle" &&
                        providerRequiresApiKeyForModels(local.provider) && (
                          <span>{t("settings.modelsStatusEnterKey")}</span>
                        )}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={apiKeyId}
                  className="text-[12px] text-txt-2 font-medium"
                >
                  {t("settings.apiKey")}
                </label>
                <div className="relative">
                  <input
                    id={apiKeyId}
                    type={showApiKey ? "text" : "password"}
                    value={local.apiKey}
                    onChange={(e) => update({ apiKey: e.target.value })}
                    placeholder="sk-..."
                    className={`${INPUT_CLASS} w-full pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    aria-label={
                      showApiKey ? t("a11y.hideApiKey") : t("a11y.showApiKey")
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-sm text-txt-3 hover:text-txt hover:bg-bg-3 transition-colors"
                  >
                    <Icon name={showApiKey ? "eye-off" : "eye"} size={14} />
                  </button>
                </div>
                {detectedProvider &&
                  detectedProvider !== local.provider &&
                  providerLabels[detectedProvider] && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-sm bg-bg border border-accent/40 text-[12px]">
                      <span className="text-txt-2 flex items-center gap-1.5">
                        <Icon name="info" size={13} className="text-accent shrink-0" />
                        {t("settings.detectedProviderHint", {
                          provider: providerLabels[detectedProvider],
                        })}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleProviderChange(detectedProvider)}
                        className="text-accent hover:text-accent-2 font-medium underline underline-offset-4 cursor-pointer"
                      >
                        {t("settings.switchProviderAction", {
                          provider: providerLabels[detectedProvider],
                        })}
                      </button>
                    </div>
                  )}
                <p className="text-[12px] text-txt-3 flex items-center gap-1.5 mt-0.5">
                  <Icon name="lock" size={12} className="shrink-0" />
                  <span>{t("settings.apiKeyPrivacyHint")}</span>
                </p>
              </div>

              {onTestConnection && (
                <div className="pt-3 border-t border-border space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-[12px] text-txt-3">
                      {t("settings.testConnectionHint")}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleRunConnectionTest("online")}
                      disabled={
                        !local.apiKey.trim() || testState.status === "testing"
                      }
                      className="pbl-btn-secondary h-9 px-3.5 text-[12px] shrink-0 disabled:opacity-50"
                    >
                      <Icon
                        name={testState.status === "testing" ? "refresh" : "bolt"}
                        size={13}
                        className={testState.status === "testing" ? "animate-spin" : ""}
                      />
                      {testState.status === "testing"
                        ? t("settings.testingConnection")
                        : t("settings.testConnection")}
                    </button>
                  </div>

                  {testState.status === "success" && (
                    <div
                      role="status"
                      className="px-3 py-2 rounded-sm bg-ok/10 border border-ok/30 text-[12px] text-ok flex items-center gap-2"
                    >
                      <Icon name="check" size={13} className="shrink-0" />
                      <span>
                        {t("settings.testConnectionSuccess", {
                          model: testState.result.model,
                          ms: String(testState.result.latencyMs),
                        })}
                      </span>
                    </div>
                  )}

                  {testState.status === "error" && (
                    <div
                      role="alert"
                      className="px-3 py-2 rounded-sm bg-danger/10 border border-danger/30 text-[12px] text-danger flex items-start gap-2"
                    >
                      <Icon name="alert-triangle" size={13} className="shrink-0 mt-0.5" />
                      <span>{testState.message}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Tab 3: Dados e Sobre ── */}
      {activeTab === "data" && (
        <div
          id={`${tabBaseId}-panel-data`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-data`}
          className="space-y-5"
        >
          {/* Resumo do histórico (sem duplicar lista completa) */}
          <div className="bg-bg-2 border border-border rounded p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-[14px] font-semibold text-txt">
                {t("settings.historyTitle")}
              </h2>
              <p className="text-[13px] text-txt-2 mt-1">
                {history.length === 0
                  ? t("settings.emptyHistory")
                  : t("settings.historySummary", {
                      count: String(history.length),
                    })}
              </p>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="pbl-btn-danger text-[13px] px-4 py-2 shrink-0"
              >
                <Icon name="trash" size={14} /> {t("settings.clearHistory")}
              </button>
            )}
          </div>

          {/* Sobre + Suporte */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-bg-2 border border-border rounded p-5 sm:p-6 flex flex-col">
              <h2 className="text-[14px] font-semibold text-txt mb-4">
                {t("settings.about")}
              </h2>
              <dl className="divide-y divide-border text-[13px] flex-1">
                <div className="flex justify-between py-2.5 first:pt-0">
                  <dt className="text-txt-2">{t("settings.version")}</dt>
                  <dd className="text-txt font-mono tabular-nums">
                    v{APP_VERSION}
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-txt-2">{t("settings.repository")}</dt>
                  <dd>
                    <a
                      href="https://github.com/marlonmotta/PROMETHEUS-BRIDGE-LEARN"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-accent hover:text-accent-2 underline underline-offset-4"
                    >
                      GitHub
                    </a>
                  </dd>
                </div>
                <div className="flex justify-between py-2.5">
                  <dt className="text-txt-2">{t("settings.platform")}</dt>
                  <dd className="text-txt font-medium">{platform}</dd>
                </div>
              </dl>
              <p className="text-[12px] text-txt-3 pt-3 mt-2 border-t border-border leading-relaxed">
                {t("settings.aboutDescription")}
              </p>
            </div>

            <div className="flex flex-col gap-5">
              {onDownloadLogs && (
                <div className="bg-bg-2 border border-border rounded p-5 sm:p-6">
                  <h2 className="text-[14px] font-semibold text-txt mb-2">
                    {t("settings.supportTitle")}
                  </h2>
                  <p
                    className="text-[13px] text-txt-2 leading-relaxed mb-4"
                    dangerouslySetInnerHTML={{ __html: t("settings.supportDesc") }}
                  />
                  <button
                    type="button"
                    onClick={() => onDownloadLogs()}
                    className="pbl-btn-secondary text-[13px] px-4 py-2"
                  >
                    <Icon name="download" size={14} /> {t("settings.downloadLog")}
                  </button>
                </div>
              )}

              <div className="bg-bg-2 border border-danger/30 rounded p-5 sm:p-6">
                <h2 className="text-[14px] font-semibold text-danger mb-1.5">
                  {t("settings.dangerZone")}
                </h2>
                <p className="text-[13px] text-txt-2 leading-relaxed mb-4">
                  {t("settings.dangerZoneDesc")}
                </p>
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="pbl-btn-danger text-[13px] px-4 py-2"
                >
                  <Icon name="trash" size={14} /> {t("settings.resetAll")}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Barra flutuante de alterações não salvas */}
      {hasUnsavedChanges && (
        <div
          role="status"
          className="fixed bottom-4 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 bg-bg-2 border border-accent/50 rounded shadow-[0_12px_32px_rgba(0,0,0,0.4)] px-4 py-3 flex items-center justify-between gap-4 sm:min-w-[420px] pbl-popover-in"
        >
          <span className="text-[13px] text-txt font-medium flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-gold shrink-0" />
            {t("settings.unsavedChanges")}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={discard}
              className="pbl-btn-secondary text-[12px] px-3 py-1.5"
            >
              {t("settings.discard")}
            </button>
            <button
              type="button"
              onClick={save}
              className="pbl-btn-primary text-[12px] px-3.5 py-1.5"
            >
              {t("settings.save")}
            </button>
          </div>
        </div>
      )}

      {/* Modais acessíveis */}
      <ConfirmDialog
        open={confirmClear}
        title={t("settings.clearHistoryConfirm")}
        description={t("settings.clearHistoryWarning", {
          count: String(history.length),
        })}
        cancelLabel={t("settings.cancel")}
        confirmLabel={t("settings.clearHistory")}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          onClearHistory();
          setConfirmClear(false);
          toast(t("settings.clearHistorySuccess"), "success");
        }}
      />

      <ConfirmDialog
        open={confirmReset}
        title={t("settings.resetConfirm")}
        description={t("settings.resetWarning")}
        cancelLabel={t("settings.cancel")}
        confirmLabel={t("settings.resetAll")}
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          const storage = getStorage();
          storage.remove("pbl_settings");
          storage.remove("pbl_history");
          storage.remove("pbl_favorites");
          storage.remove("pbl_api_key");
          storage.remove("pbl_personas_cache");
          clearCachedModels();
          onDeleteApiKey?.();
          setConfirmReset(false);
          window.location.reload();
        }}
      />
    </section>
  );
});
