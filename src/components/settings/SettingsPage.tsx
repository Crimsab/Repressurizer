import { lazy, Suspense, useState, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useSettingsStore } from "../../stores/settingsStore";
import { useGameStore } from "../../stores/gameStore";
import { useCategoryStore } from "../../stores/categoryStore";
import { useFamilyStore } from "../../stores/familyStore";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { useWishlistStore } from "../../stores/wishlistStore";
import { useSteamAppIndexStore } from "../../stores/steamAppIndexStore";
import { isSteamAppIndexStale } from "../../lib/steamAppIndex";
import { useHltbStore } from "../../stores/hltbStore";
import {
  listBackups,
  restoreBackup,
  deleteBackup,
  createManualBackup,
  loadCollections,
  getCacheInfo,
  testSteamApiKey,
} from "../../lib/tauri";
import type { CacheInfo } from "../../lib/tauri";
import type {
  BackupInfo,
} from "../../lib/types";
import {
  X,
  Key,
  Info,
  Warning,
  CheckCircle,
  ClockCounterClockwise,
  Database,
  Palette,
  CloudArrowDown,
  UsersThree,
  MagnifyingGlass,
  Wrench,
  SlidersHorizontal,
} from "@phosphor-icons/react";
import { useT } from "../../lib/i18n";
import { runtimeGeneration } from "../../lib/runtimeGeneration";
import { DialogOverlay } from "../ui/DialogOverlay";
import { ResizableDialogPanel } from "../ui/ResizableDialogPanel";
import { automationPublishStatusPatch, publishAutomationSnapshot } from "../../lib/automationPublish";
import {
  normalizeSettingsSearchText,
  rankSettingsSearchSections,
  type RankedSettingsSearchSection,
} from "../../lib/settingsSearch";
import { settingsSearchSections } from "./settingsSearchSections";
import { NumberSetting } from "./SettingsControls";
import { BackgroundSettingsSection, SteamLibraryRefreshSection } from "./GeneralSettingsSections";
import { useTransientMessage } from "./useTransientMessage";
import {
  SettingsNavigation,
  type SettingsTab,
  type SettingsTabItem,
} from "./SettingsNavigation";
import { BackupsTab, formatSize } from "./data/SettingsDataPanels";
import {
  type AutomationLogFilter,
  type AutomationLogSort,
} from "./automation/AutomationSettingsDialogs";
import {
  DepressurizerDatabaseImportDialog,
} from "./data/DepressurizerDatabaseImportDialog";
import { AppIdImportDialog } from "./data/AppIdImportDialog";
import { IgnoredSettingsTab, useIgnoredSettingsCount } from "./IgnoredSettingsTab";
import { PerformanceSettingsSection } from "./PerformanceSettingsSection";
import { AboutSettingsSections } from "./AboutSettingsSections";
import { SteamFamilySettingsSection } from "./steam-family/SteamFamilySettingsSection";
import { useSteamFamilySettings } from "./steam-family/useSteamFamilySettings";
import { AutomationSettingsSection } from "./automation/AutomationSettingsSection";
import { CoreSettingsSection } from "./CoreSettingsSections";
import { MaintenanceSettingsSection } from "./data/MaintenanceSettingsSection";
import { useMaintenanceSettings } from "./data/useMaintenanceSettings";
import { IntegrationsSettingsSection } from "./IntegrationsSettingsSection";
import { ToolbarSettingsTab } from "./ToolbarSettingsTab";

const AppearanceTab = lazy(() =>
  import("./AppearanceSettingsTab").then((module) => ({ default: module.AppearanceTab }))
);
const AutomationLogsDialog = lazy(() =>
  import("./automation/AutomationSettingsDialogs").then((module) => ({ default: module.AutomationLogsDialog }))
);
const AutomationGuideDialog = lazy(() =>
  import("./automation/AutomationSettingsDialogs").then((module) => ({ default: module.AutomationGuideDialog }))
);

interface SettingsPageProps {
  onClose: () => void;
  initialTab?: SettingsTab;
}

export function SettingsPage({ onClose, initialTab = "general" }: SettingsPageProps) {
  const settings = useSettingsStore();
  const t = useT();
  const games = useGameStore((s) => s.games);
  const details = useGameStore((s) => s.details);
  const hltbData = useHltbStore((s) => s.data);
  const gameCount = Object.keys(games).length;
  const setGames = useGameStore((s) => s.setGames);
  const cachedDetailsCount = useGameStore((s) => Object.keys(s.details).length);
  const clearDetailsCache = useGameStore((s) => s.clearDetailsCache);
  const ignoredSettingsCount = useIgnoredSettingsCount();
  const setCollections = useCategoryStore((s) => s.setCollections);

  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [testingApiKey, setTestingApiKey] = useState(false);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const { message, messageIsError, setMessage, clearMessage } = useTransientMessage();
  const maintenance = useMaintenanceSettings(setMessage, setApiKey);
  const steamFamilySettings = useSteamFamilySettings(setMessage);
  const [selectedTab, setTab] = useState<SettingsTab>(initialTab);
  const searchInput = useRef<HTMLInputElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [settingsSearch, setSettingsSearch] = useState("");
  const [showAutomationLogs, setShowAutomationLogs] = useState(false);
  const [showAutomationGuide, setShowAutomationGuide] = useState(false);
  const [automationLogFilter, setAutomationLogFilter] = useState<AutomationLogFilter>("all");
  const [automationLogSort, setAutomationLogSort] = useState<AutomationLogSort>("desc");
  const [cacheInfo, setCacheInfo] = useState<CacheInfo | null>(null);
  const [publishingAutomation, setPublishingAutomation] = useState(false);
  const steamAppIndex = useSteamAppIndexStore((s) => s.data);
  const steamAppIndexRefreshing = useSteamAppIndexStore((s) => s.refreshing);
  const steamAppIndexError = useSteamAppIndexStore((s) => s.error);
  const [pendingAction, setPendingAction] = useState<{
    type: "restore" | "delete" | "reset";
    backup?: BackupInfo;
    message: string;
  } | null>(null);

  useEffect(() => {
    setApiKey(settings.apiKey);
  }, [settings.apiKey]);

  const loadBackups = async () => {
    setLoadingBackups(true);
    try {
      const list = await listBackups(settings.steamPath, settings.steamId3);
      setBackups(list);
    } catch (e) {
      setMessage(t("settings.backups.loadFailed", { error: String(e) }));
    }
    setLoadingBackups(false);
  };

  const handleRestore = (backup: BackupInfo) => {
    setPendingAction({
      type: "restore",
      backup,
      message: t("backups.restoreConfirm", { date: formatTimestamp(backup.timestamp) }),
    });
  };

  const handleDeleteBackup = (backup: BackupInfo) => {
    setPendingAction({
      type: "delete",
      backup,
      message: t("backups.deleteConfirm", { date: formatTimestamp(backup.timestamp) }),
    });
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);

    if (action.type === "restore" && action.backup) {
      setRestoring(true);
      setMessage("");
      try {
        await restoreBackup(settings.steamPath, settings.steamId3, action.backup.filename);
        const collections = await loadCollections(settings.steamPath, settings.steamId3);
        setCollections(collections);
        setMessage(t("backups.restored"));
        loadBackups();
      } catch (e) {
        setMessage(t("toast.restoreFailed", { error: String(e) }));
      }
      setRestoring(false);
    } else if (action.type === "delete" && action.backup) {
      try {
        await deleteBackup(settings.steamPath, settings.steamId3, action.backup.filename);
        setMessage(t("backups.deleted"), 2000);
        loadBackups();
      } catch (e) {
        setMessage(t("toast.deleteFailed", { error: String(e) }));
      }
    } else if (action.type === "reset") {
      settings.reset();
      onClose();
    }
  };

  const handleManualBackup = async () => {
    try {
      await createManualBackup(settings.steamPath, settings.steamId3, "");
      setMessage(t("backups.created"), 2000);
      loadBackups();
    } catch (e) {
      setMessage(t("toast.backupFailed", { error: String(e) }));
    }
  };

  const handleSaveApiKey = () => {
    const trimmed = apiKey.trim();
    setApiKey(trimmed);
    settings.setSettings({ apiKey: trimmed });
    setMessage(trimmed ? t("settings.apiKey.saved") : t("settings.integration.keyRemoved"), 2000);
  };

  const handleTestApiKey = async () => {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setMessage(t("settings.apiKey.testMissing"));
      return;
    }
    const targetSteamId64 = settings.steamId64;
    const generation = runtimeGeneration();
    setTestingApiKey(true);
    setMessage("");
    try {
      const result = await testSteamApiKey(trimmed, targetSteamId64);
      const currentSettings = useSettingsStore.getState();
      if (generation !== runtimeGeneration() || currentSettings.steamId64 !== targetSteamId64) {
        return;
      }
      if (result.persona_name && !currentSettings.steamPersonaName) {
        currentSettings.setSettings({ steamPersonaName: result.persona_name });
      }
      const name = result.persona_name || currentSettings.steamPersonaName || targetSteamId64;
      if (result.library_likely_private) {
        setMessage(t("settings.apiKey.testPrivate", { name }), 8000);
      } else {
        setMessage(t("settings.apiKey.testValid", { name, count: result.game_count }), 6000);
      }
    } catch {
      if (generation !== runtimeGeneration() || useSettingsStore.getState().steamId64 !== targetSteamId64) {
        return;
      }
      setMessage(t("settings.apiKey.testFailed", { error: t("settings.apiKey.help") }), 8000);
    } finally {
      setTestingApiKey(false);
    }
  };

  const handleRefreshSteamAppIndex = async () => {
    setMessage("");
    try {
      await useSteamAppIndexStore.getState().refresh(settings.apiKey);
      const current = Object.values(useGameStore.getState().games);
      if (current.length > 0) setGames(current);
      setMessage(t("settings.steamAppIndex.refreshed"), 2000);
    } catch (e) {
      setMessage(t("settings.steamAppIndex.failed", { error: String(e) }));
    }
  };

  const handlePublishAutomation = async () => {
    setPublishingAutomation(true);
    setMessage("");
    try {
      const achievementState = useAchievementsStore.getState();
      const wishlistState = useWishlistStore.getState();
      const familyState = useFamilyStore.getState();
      const result = await publishAutomationSnapshot({
        settings,
        games,
        collections: useCategoryStore.getState().collections,
        details,
        hltbData,
        achievements: achievementState.summaries,
        wishlistItems: wishlistState.items,
        wishlistLastFetched: wishlistState.lastFetched,
        familyApps: familyState.apps,
        familyAuthUsed: familyState.authUsed,
        familyOwnerSteamId: familyState.ownerSteamId,
        familyLastFetched: familyState.lastFetched,
        appVersion: __APP_VERSION__,
      });
      settings.setSettings({
        automationPublishLastChecksum: result.snapshot.checksum,
        automationPublishLastPublishedAt: new Date().toISOString(),
        ...automationPublishStatusPatch(
          settings,
          "success",
          t("settings.automationExport.published", { status: result.http.status }),
          result.http.status
        ),
      });
      setMessage(t("settings.automationExport.published", { status: result.http.status }));
    } catch (e) {
      const errorMessage = t("settings.automationExport.failed", { error: String(e) });
      settings.setSettings(automationPublishStatusPatch(settings, "failed", errorMessage));
      setMessage(errorMessage);
    } finally {
      setPublishingAutomation(false);
    }
  };

  const handleReset = () => {
    setPendingAction({
      type: "reset",
      message: t("settings.reset.confirm"),
    });
  };

  const steamAppIndexCount = Object.keys(steamAppIndex.apps).length;
  const steamAppIndexStale = isSteamAppIndexStale(steamAppIndex);
  const settingsSearchText = normalizeSettingsSearchText(settingsSearch);
  const settingsSections = useMemo(() => settingsSearchSections(t), [t]);
  const matchedSettingsSections = useMemo<RankedSettingsSearchSection<SettingsTab>[]>(() => {
    return rankSettingsSearchSections(settingsSearchText, settingsSections);
  }, [settingsSearchText, settingsSections]);
  const selectedResult = settingsSearchText && target
    ? matchedSettingsSections.find((section) => section.id === target)
    : undefined;
  const tab = selectedResult?.tab ?? (settingsSearchText ? matchedSettingsSections[0]?.tab : undefined) ?? selectedTab;
  const visibleSectionIds = new Set(
    (selectedResult ? [selectedResult] : matchedSettingsSections)
      .filter((section) => section.tab === tab)
      .map((section) => section.id)
  );
  const isSectionVisible = (id: string) => visibleSectionIds.has(id);
  const changeTab = (next: SettingsTab) => {
    setTab(next);
    setTarget(null);
    setSettingsSearch("");
  };
  const clearSearch = () => {
    changeTab(tab);
    searchInput.current?.focus();
  };
  const revealSection = (id: string) => {
    const section = settingsSections.find((item) => item.id === id);
    if (!section) return;
    if (!settingsSearchText || !matchedSettingsSections.some((item) => item.id === id)) {
      setSettingsSearch(section.label);
    }
    setTarget(id);
    setTab(section.tab);
    content.current?.focus({ preventScroll: true });
    if (content.current) content.current.scrollTop = 0;
  };
  useLayoutEffect(() => {
    if (content.current) content.current.scrollTop = 0;
  }, [tab, settingsSearchText, target]);
  useEffect(() => {
    if (tab === "backups") loadBackups();
    if (tab === "data") getCacheInfo().then(setCacheInfo).catch(() => {});
  }, [tab]);

  const countTabMatches = (targetTab: SettingsTab) =>
    settingsSearchText ? matchedSettingsSections.filter((section) => section.tab === targetTab).length : 0;
  const settingsTabs: SettingsTabItem[] = [
    { id: "general", label: t("settings.general"), icon: <Info size={14} /> },
    { id: "steam", label: t("settings.steam"), icon: <UsersThree size={14} /> },
    { id: "automation", label: t("settings.automation"), icon: <CloudArrowDown size={14} /> },
    { id: "appearance", label: t("settings.appearance"), icon: <Palette size={14} /> },
    { id: "toolbar", label: t("settings.toolbar.title"), icon: <SlidersHorizontal size={14} /> },
    { id: "data", label: t("settings.data"), icon: <Database size={14} /> },
    { id: "backups", label: t("settings.backups"), icon: <ClockCounterClockwise size={14} /> },
    {
      id: "ignored",
      label: t("settings.ignored"),
      icon: <Warning size={14} />,
      badge: ignoredSettingsCount,
    },
    { id: "tools", label: t("settings.integrations"), icon: <Wrench size={14} /> },
    { id: "about", label: t("settings.aboutTab"), icon: <Info size={14} /> },
  ];
  const filteredAutomationLogs = useMemo(() => {
    const logs = [...(settings.automationPublishLogs ?? [])];
    const filtered =
      automationLogFilter === "all"
        ? logs
        : logs.filter((entry) => entry.status === automationLogFilter);
    return filtered.sort((a, b) => {
      const delta = Date.parse(a.timestamp) - Date.parse(b.timestamp);
      return automationLogSort === "asc" ? delta : -delta;
    });
  }, [settings.automationPublishLogs, automationLogFilter, automationLogSort]);

  return (
    <DialogOverlay
      label={t("settings.title")}
      initialFocusRef={searchInput}
      onClose={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-black/60 p-4 backdrop-blur-sm sm:p-6"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <ResizableDialogPanel
        dialogId="settings"
        defaultSize={{ width: 1040, height: 760 }}
        minSize={{ width: 720, height: 520 }}
        viewportMargin={24}
        className="relative flex flex-col rounded-2xl border border-repressurizer-border bg-repressurizer-surface shadow-[0_24px_64px_rgba(0,0,0,0.6)] animate-fade-in"
      >
        {({ sizeControls }) => (
          <>
        {/* Header */}
        <div className="flex items-center justify-between border-b border-repressurizer-border px-6 py-4">
          <h2 className="text-base font-semibold text-repressurizer-text">{t("settings.title")}</h2>
          <div className="flex items-center gap-1">
            {sizeControls}
            <button
              onClick={onClose}
              aria-label={t("common.close")}
              className="btn-press flex items-center justify-center w-7 h-7 rounded-lg text-repressurizer-text-muted transition-colors hover:text-white hover:bg-repressurizer-surface-hover"
            >
              <X size={16} weight="bold" />
            </button>
          </div>
        </div>

        <div className="border-b border-repressurizer-border px-6 py-3">
          <div className="relative">
            <MagnifyingGlass
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-repressurizer-text-faint"
            />
            <input
              type="text"
              ref={searchInput}
              aria-label={t("settings.search.placeholder")}
              value={settingsSearch}
              onChange={(e) => {
                setTarget(null);
                setSettingsSearch(e.target.value);
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === "Escape" && settingsSearch) {
                  event.preventDefault();
                  event.stopPropagation();
                  clearSearch();
                } else if (event.key === "Enter" && settingsSearchText && matchedSettingsSections.length) {
                  event.preventDefault();
                  revealSection(matchedSettingsSections[0].id);
                }
              }}
              placeholder={t("settings.search.placeholder")}
              className="w-full rounded-xl border border-repressurizer-border bg-repressurizer-bg py-2 pl-9 pr-9 text-base sm:text-sm text-repressurizer-text placeholder:text-repressurizer-text-faint transition-colors focus:border-repressurizer-accent focus-ring"
            />
            {settingsSearch && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label={t("settings.search.clear")}
                className="btn-press absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-repressurizer-text-faint transition-colors hover:bg-repressurizer-surface-hover hover:text-repressurizer-text"
              >
                <X size={13} weight="bold" />
              </button>
            )}
          </div>
          {settingsSearchText && matchedSettingsSections.length > 0 && (
            <div className="mt-2 flex max-h-24 flex-wrap items-center gap-2 overflow-auto">
              <span role="status" className="text-xs text-repressurizer-text-muted">
                {t("settings.search.matches", { count: matchedSettingsSections.length })}
              </span>
              {matchedSettingsSections.map((section) => (
                <button
                  key={`${section.tab}-${section.id}`}
                  type="button"
                  onClick={() => revealSection(section.id)}
                  aria-pressed={section.id === selectedResult?.id}
                  className={`btn-press rounded-lg border px-2 py-1 text-xs transition-colors ${
                    section.id === (selectedResult ?? matchedSettingsSections[0]).id
                      ? "border-repressurizer-accent/40 bg-repressurizer-accent/10 text-repressurizer-accent"
                      : "border-repressurizer-border-subtle bg-repressurizer-bg text-repressurizer-text-muted hover:text-repressurizer-text"
                  }`}
                >
                  {section.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <SettingsNavigation
            tabs={settingsTabs}
            activeTab={tab}
            onTabChange={changeTab}
            countTabMatches={countTabMatches}
            variant="mobile"
          />
          <SettingsNavigation
            tabs={settingsTabs}
            activeTab={tab}
            onTabChange={changeTab}
            countTabMatches={countTabMatches}
            variant="desktop"
          />

        {/* Content */}
        <div ref={content} role="group" aria-label={selectedResult?.label ?? settingsTabs.find((item) => item.id === tab)?.label}
          tabIndex={-1} className="min-w-0 flex-1 overflow-auto p-4 sm:p-6">
          {message && (
            <div role={messageIsError ? "alert" : "status"} className={`sticky top-0 z-10 mb-4 flex items-start gap-2 rounded-xl border bg-repressurizer-surface p-3.5 text-sm ${
              messageIsError
                ? "border-repressurizer-danger/20 text-repressurizer-danger"
                : "border-repressurizer-success/20 text-repressurizer-success"
            }`}>
              {messageIsError
                ? <Warning size={16} weight="fill" className="mt-0.5 shrink-0" />
                : <CheckCircle size={16} weight="fill" className="mt-0.5 shrink-0" />}
              <p className="min-w-0 flex-1 break-words leading-relaxed">{message}</p>
              <button
                type="button"
                onClick={clearMessage}
                aria-label={t("settings.message.dismiss")}
                className="btn-press -mr-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-current opacity-60 transition-opacity hover:bg-white/5 hover:opacity-100"
              >
                <X size={13} weight="bold" />
              </button>
            </div>
          )}

          {settingsSearchText && matchedSettingsSections.length === 0 && (
            <div role="status" className="mb-4 rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg px-4 py-3 text-sm text-repressurizer-text-muted">
              {t("settings.search.noResults")}
            </div>
          )}

          {(["general", "steam", "automation", "data", "tools", "about"] as SettingsTab[]).includes(tab) && (
            <div className="space-y-6">
              {isSectionVisible("overview") && (
                <CoreSettingsSection section="overview" gameCount={gameCount} onAccountSwitched={onClose} />
              )}

              {isSectionVisible("background") && <BackgroundSettingsSection />}

              {/* API Key */}
              {isSectionVisible("api") && (
              <div>
                <label
                  htmlFor="settings-steam-api-key"
                  className="mb-1.5 block text-[11px] uppercase tracking-wider text-repressurizer-text-faint font-medium"
                >
                  {t("settings.apiKey")}
                </label>
                <div className="flex flex-wrap gap-2">
                  <div className="relative min-w-32 flex-1">
                    <Key size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-repressurizer-text-faint pointer-events-none" />
                    <input
                      id="settings-steam-api-key"
                      type="password"
                      autoComplete="off"
                      readOnly={testingApiKey}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder={t("setup.apiKey.placeholder")}
                      className="h-10 w-full rounded-lg border border-repressurizer-border bg-repressurizer-bg pl-9 pr-3 text-base sm:text-sm text-repressurizer-text placeholder:text-repressurizer-text-faint transition-colors focus:border-repressurizer-accent focus-ring"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => { void handleTestApiKey(); }}
                    disabled={testingApiKey || !apiKey.trim()}
                    className="btn-press h-10 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-4 text-sm font-medium text-repressurizer-text transition-colors hover:bg-repressurizer-surface-hover disabled:opacity-40"
                  >
                    {testingApiKey ? t("settings.apiKey.testing") : t("settings.apiKey.test")}
                  </button>
                  <button
                    type="button"
                    disabled={testingApiKey || apiKey.trim() === settings.apiKey}
                    onClick={handleSaveApiKey}
                    className="btn-press disabled:opacity-50 h-10 rounded-lg bg-repressurizer-accent px-5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover"
                  >
                    {apiKey.trim() || !settings.apiKey ? t("settings.apiKey.save") : t("common.delete")}
                  </button>
                </div>
                {apiKey.trim() !== settings.apiKey && (
                  <p role="status" className="mt-1 text-xs text-repressurizer-text-muted">{t("statusbar.unsaved")}</p>
                )}
                <a
                  href="https://steamcommunity.com/dev/apikey"
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 inline-block text-xs text-repressurizer-accent transition-colors hover:text-repressurizer-accent-hover"
                >
                  {t("setup.apiKey.link")}
                </a>
              </div>
              )}

              {isSectionVisible("libraryRefresh") && <SteamLibraryRefreshSection />}

              {isSectionVisible("family") && (
                <SteamFamilySettingsSection controller={steamFamilySettings} />
              )}

              {(isSectionVisible("steamtools") || isSectionVisible("ggdeals") || isSectionVisible("mcp") || isSectionVisible("sources") || isSectionVisible("libraryTools")) && (
                <IntegrationsSettingsSection
                  showSources={isSectionVisible("sources")}
                  showLibraryTools={isSectionVisible("libraryTools")}
                  onNavigate={revealSection}
                  onClose={onClose}
                  showSam={isSectionVisible("steamtools")}
                  showGgDeals={isSectionVisible("ggdeals")}
                  showMcp={isSectionVisible("mcp")}
                  onSaved={(savedMessage) => setMessage(savedMessage, 2000)}
                />
              )}

              {isSectionVisible("display") && (
                <CoreSettingsSection section="display" gameCount={gameCount} />
              )}

              {isSectionVisible("currency") && (
                <CoreSettingsSection section="currency" gameCount={gameCount} />
              )}

              {/* Fetch Speed */}
              {(isSectionVisible("performance") || isSectionVisible("proxy")) && (
                <PerformanceSettingsSection showSpeed={isSectionVisible("performance")} showProxy={isSectionVisible("proxy")} />
              )}

              {/* Cache */}
              {isSectionVisible("data") && (
              <div className="space-y-3">
                <h3 className="text-[11px] uppercase tracking-wider text-repressurizer-text-faint font-medium">{t("settings.steamAppIndex")}</h3>
                <div className="flex items-center gap-3 rounded-xl bg-repressurizer-bg border border-repressurizer-border-subtle px-4 py-3">
                  <CloudArrowDown size={15} weight="duotone" className="text-repressurizer-text-faint shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-repressurizer-text">
                      {t("settings.steamAppsIndexed", { count: steamAppIndexCount })}
                    </p>
                    <p className="mt-0.5 text-xs text-repressurizer-text-faint">
                      {steamAppIndex.fetchedAt > 0
                        ? t("settings.steamAppIndex.lastRefreshed", {
                            date: new Date(steamAppIndex.fetchedAt).toLocaleDateString(),
                            suffix: steamAppIndexStale ? t("settings.steamAppIndex.refreshRecommended") : "",
                          })
                        : t("settings.steamAppIndex.desc")}
                    </p>
                    {steamAppIndexError && (
                      <p className="mt-1 text-xs text-repressurizer-danger">{steamAppIndexError}</p>
                    )}
                  </div>
                  <button
                    onClick={handleRefreshSteamAppIndex}
                    disabled={steamAppIndexRefreshing}
                    className="btn-press shrink-0 rounded-lg bg-repressurizer-accent/15 px-3 py-1.5 text-xs font-medium text-repressurizer-accent transition-colors hover:bg-repressurizer-accent/25 disabled:opacity-40"
                  >
                    {steamAppIndexRefreshing ? t("settings.refreshing") : t("settings.refresh")}
                  </button>
                </div>

                <h3 className="text-[11px] uppercase tracking-wider text-repressurizer-text-faint font-medium">{t("settings.cache")}</h3>
                <div className="flex items-center gap-3 rounded-xl bg-repressurizer-bg border border-repressurizer-border-subtle px-4 py-3">
                  <Database size={15} weight="duotone" className="text-repressurizer-text-faint shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-repressurizer-text">
                      {t("settings.cached", { count: cachedDetailsCount })}
                    </p>
                    <p className="mt-0.5 text-xs text-repressurizer-text-faint">{t("settings.cache.desc")}</p>
                  </div>
                  <button
                    onClick={clearDetailsCache}
                    disabled={cachedDetailsCount === 0}
                    className="btn-press shrink-0 rounded-lg border border-repressurizer-danger/30 px-3 py-1.5 text-xs text-repressurizer-danger transition-colors hover:bg-repressurizer-danger/10 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {t("settings.clearCache")}
                  </button>
                </div>
                <div className="rounded-xl bg-repressurizer-bg border border-repressurizer-border-subtle px-4 py-3">
                  <NumberSetting
                    label={t("settings.detailsCacheMaxAge")}
                    value={settings.detailsCacheMaxAgeDays ?? 30}
                    suffix={t("settings.detailsCacheMaxAge.suffix")}
                    min={0}
                    max={3650}
                    step={1}
                    onChange={(detailsCacheMaxAgeDays) => settings.setSettings({ detailsCacheMaxAgeDays })}
                  />
                  <p className="mt-2 text-xs leading-relaxed text-repressurizer-text-faint">
                    {t("settings.detailsCacheMaxAge.desc")}
                  </p>
                </div>
                {cacheInfo && (
                  <div className="rounded-xl bg-repressurizer-bg border border-repressurizer-border-subtle px-4 py-3 space-y-2">
                    <p className="text-[10px] font-mono text-repressurizer-text-faint break-all">{cacheInfo.path}</p>
                    <div className="flex gap-4 text-xs text-repressurizer-text-muted">
                      <span>{t("settings.cache.details")}: <span className="font-mono text-repressurizer-text">{formatSize(cacheInfo.details_bytes)}</span></span>
                      <span>HLTB: <span className="font-mono text-repressurizer-text">{formatSize(cacheInfo.hltb_bytes)}</span></span>
                      <span>{t("settings.cache.ignored")}: <span className="font-mono text-repressurizer-text">{formatSize(cacheInfo.failed_bytes)}</span></span>
                    </div>
                  </div>
                )}
              </div>
              )}

              {isSectionVisible("maintenance") && (
                <MaintenanceSettingsSection
                  diagnosticsExporting={maintenance.diagnosticsExporting}
                  importingDepressurizer={maintenance.importingDepressurizer}
                  importingDepressurizerDatabase={maintenance.importingDepressurizerDatabase}
                  importingShortcuts={maintenance.importingShortcuts}
                  importingLegacyConfig={maintenance.importingLegacyConfig}
                  importingLocalLibrary={maintenance.importingLocalLibrary}
                  lastDepressurizerImport={maintenance.lastDepressurizerImport}
                  lastDepressurizerDatabaseImport={
                    maintenance.lastDepressurizerDatabaseImport
                  }
                  onImportDepressurizerProfile={maintenance.handleImportDepressurizerProfile}
                  onShowAppIdImport={maintenance.openAppIdImport}
                  onShowDepressurizerDatabaseImport={
                    maintenance.openDepressurizerDatabaseImport
                  }
                  onImportShortcuts={maintenance.handleImportShortcuts}
                  onImportLegacyConfig={maintenance.handleImportLegacySharedConfig}
                  onImportLocalLibrary={maintenance.handleImportLocalLicenseLibrary}
                  onExportDiagnostics={maintenance.handleExportDiagnostics}
                />
              )}

              {isSectionVisible("automation") && (
                <AutomationSettingsSection
                  gameCount={gameCount}
                  publishing={publishingAutomation}
                  onPublish={handlePublishAutomation}
                  onShowGuide={() => setShowAutomationGuide(true)}
                  onShowLogs={() => setShowAutomationLogs(true)}
                />
              )}

              <AboutSettingsSections
                isSectionVisible={isSectionVisible}
                onReset={handleReset}
              />
            </div>
          )}

          {tab === "appearance" && visibleSectionIds.size > 0 && (
            <Suspense fallback={<div className="skeleton h-40 w-full rounded-xl" />}>
              <AppearanceTab isSectionVisible={isSectionVisible} reveal={selectedResult?.id} />
            </Suspense>
          )}

          {isSectionVisible("toolbar") && <ToolbarSettingsTab />}

          {isSectionVisible("backups") && (
            <BackupsTab
              backups={backups}
              loading={loadingBackups}
              restoring={restoring}
              onRestore={handleRestore}
              onDelete={handleDeleteBackup}
              onManualBackup={handleManualBackup}
            />
          )}

          {isSectionVisible("ignored") && <IgnoredSettingsTab />}
        </div>
        </div>

        {showAutomationLogs && (
          <Suspense fallback={null}>
            <AutomationLogsDialog
              logs={filteredAutomationLogs}
              filter={automationLogFilter}
              sort={automationLogSort}
              onFilterChange={setAutomationLogFilter}
              onSortChange={setAutomationLogSort}
              onClose={() => setShowAutomationLogs(false)}
            />
          </Suspense>
        )}

        {showAutomationGuide && (
          <Suspense fallback={null}>
            <AutomationGuideDialog onClose={() => setShowAutomationGuide(false)} />
          </Suspense>
        )}

        {maintenance.showDepressurizerDatabaseImport && (
          <DepressurizerDatabaseImportDialog
            options={maintenance.depressurizerDatabaseOptions}
            gameCount={gameCount}
            importing={maintenance.importingDepressurizerDatabase}
            onChange={maintenance.updateDepressurizerDatabaseOptions}
            onSelectFile={() => void maintenance.handleChooseDepressurizerDatabaseFile()}
            onImport={() => void maintenance.handleImportDepressurizerDatabase()}
            onClose={maintenance.closeDepressurizerDatabaseImport}
          />
        )}

        {maintenance.showAppIdImport && (
          <AppIdImportDialog
            onClose={maintenance.closeAppIdImport}
            onImported={(message) => setMessage(message, 5000)}
          />
        )}

        {/* Confirmation dialog */}
        {pendingAction && (
          <DialogOverlay
            label={pendingAction.message}
            onClose={() => setPendingAction(null)}
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/50 rounded-2xl backdrop-blur-sm"
          >
            <div className="mx-6 w-full max-w-sm animate-fade-in rounded-xl border border-repressurizer-border bg-repressurizer-surface p-5 shadow-[0_16px_48px_rgba(0,0,0,0.5)]">
              <p className="text-sm text-repressurizer-text leading-relaxed">{pendingAction.message}</p>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  onClick={() => setPendingAction(null)}
                  className="btn-press rounded-lg px-4 py-1.5 text-sm text-repressurizer-text-muted transition-colors hover:text-white hover:bg-repressurizer-surface-hover"
                >
                  {t("common.cancel")}
                </button>
                <button
                  onClick={handleConfirmAction}
                  className={`btn-press rounded-lg px-4 py-1.5 text-sm font-medium text-white transition-colors ${
                    pendingAction.type === "delete" || pendingAction.type === "reset"
                      ? "bg-repressurizer-danger hover:bg-repressurizer-danger/80"
                      : "bg-repressurizer-accent hover:bg-repressurizer-accent-hover"
                  }`}
                >
                  {pendingAction.type === "restore" ? t("backups.restore") : pendingAction.type === "delete" ? t("common.delete") : t("settings.reset")}
                </button>
              </div>
            </div>
          </DialogOverlay>
        )}
          </>
        )}
      </ResizableDialogPanel>
    </DialogOverlay>
  );
}

function formatTimestamp(ts: string): string {
  if (ts.length >= 15) {
    return `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)} ${ts.slice(9, 11)}:${ts.slice(11, 13)}:${ts.slice(13, 15)}`;
  }
  return ts;
}
