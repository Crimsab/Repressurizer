import { captureCollectionOperation, canReplaceCollections, isCurrentProfile } from "./lib/collectionOperations";
import { scopedListener } from "./lib/asyncListener";
import { isEditingText } from "./lib/keyboardTarget";
import { flushPersistence } from "./lib/persistenceQueue";
import { runtimeGeneration } from "./lib/runtimeGeneration";
import { Component, lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode, ErrorInfo } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { listen } from "@tauri-apps/api/event";
import { useSettingsStore, applyAccentColor, applyTheme } from "./stores/settingsStore";
import { useGameStore } from "./stores/gameStore";
import { useCategoryStore } from "./stores/categoryStore";
import { useHltbStore } from "./stores/hltbStore";
import { useFailedGamesStore } from "./stores/failedGamesStore";
import { useFriendsStore } from "./stores/friendsStore";
import { useWishlistStore } from "./stores/wishlistStore";
import { useAchievementsStore } from "./stores/achievementsStore";
import { useStatusStore } from "./stores/statusStore";
import { useNotesStore } from "./stores/notesStore";
import { useTagsStore } from "./stores/tagsStore";
import { useReviewStore } from "./stores/reviewStore";
import { useHltbIgnoredStore } from "./stores/hltbIgnoredStore";
import { useToastStore } from "./stores/toastStore";
import { useFamilyStore } from "./stores/familyStore";
import { usePlayHistoryStore } from "./stores/playHistoryStore";
import {
  markLibraryWindowHidden,
  requestLibraryRefreshOnResume,
  type LibraryResumeRefreshState,
} from "./lib/libraryRefreshPolicy";
import { useSteamAppIndexStore } from "./stores/steamAppIndexStore";
import { useSteamRatingsStore } from "./stores/steamRatingsStore";
import { useAppNameOverrideStore } from "./stores/appNameOverrideStore";
import { useBackgroundFetchStore } from "./stores/backgroundFetchStore";
import { useProviderHealthStore } from "./stores/providerHealthStore";
import { useEntityJournalStore } from "./stores/entityJournalStore";
import { watchInboxMetadata } from "./stores/inboxMetadata";
import { useLibraryInboxStore } from "./stores/libraryInboxStore";
import { useCollectionTimeMachineStore } from "./stores/collectionTimeMachineStore";
import { useConflictResolverStore } from "./stores/conflictResolverStore";
import { useProfileStore } from "./stores/profileStore";
import { useProfileSyncStore } from "./stores/profileSyncStore";
import { useStoragePlannerStore } from "./stores/storagePlannerStore";
import { useDeckPackStore } from "./stores/deckPackStore";
import { useCommunityRulePackStore } from "./stores/communityRulePackStore";
import { useMetadataHealthStore } from "./stores/metadataHealthStore";
import { useAppIdImportStore } from "./stores/appIdImportStore";
import { useProtonDbStore } from "./stores/protonDbStore";
import { useCustomArtworkStore } from "./stores/customArtworkStore";
import {
  fetchLibrary,
  loadCollections,
  loadInstalledLibrary,
  loadLocalLicenseLibrary,
  createManualBackup,
  fetchPlayerSummary,
  hideMainWindow,
  quitApp,
  getStartupContext,
} from "./lib/tauri";
import type { StartupContext } from "./lib/tauri";
import { loadOwnedGamesCache, saveOwnedGamesCache } from "./lib/ownedGamesCache";
import {
  checkForAppUpdate,
  DEFAULT_UPDATE_CHECK_INTERVAL_HOURS,
  manualUpdateMessageKey,
  MIN_UPDATE_CHECK_INTERVAL_HOURS,
  shouldCheckForAppUpdateAfterResume,
} from "./lib/updater";
import { mergeCollectionOnlyGames } from "./lib/libraryMerge";
import { reconcileLinkedAppIdImports } from "./lib/appIdImport";
import {
  automationPublishDue,
  automationPublishStatusPatch,
  buildAutomationSnapshotFromContext,
  publishAutomationSnapshot,
} from "./lib/automationPublish";
import { appLog } from "./lib/appLog";
import { startCachePreparation } from "./lib/cachePreparation";
import { notifyDesktop } from "./lib/desktopNotifications";
import { useT } from "./lib/i18n";
import { Header } from "./components/layout/Header";
import { Sidebar } from "./components/layout/sidebar/Sidebar";
import { GameGrid } from "./components/games/GameGrid";
const DiaryPage = lazy(() => import("./components/diary/DiaryPage").then((module) => ({ default: module.DiaryPage })));
import { useDiaryStore } from "./stores/diaryStore";
import { createDiaryBackup, deleteDiaryBackup, listDiaryBackups } from "./lib/tauri";
import { DiaryFinishPrompt } from "./components/diary/DiaryFinishPrompt";
import { StatusBar } from "./components/layout/StatusBar";
import { FilterBar } from "./components/layout/FilterBar";
import { ToastContainer } from "./components/ui/Toast";
import { SaveBackupWorker } from "./components/studio/SaveBackupWorker";
import { CommandPalette } from "./components/layout/CommandPalette";
import { checkWishlistSales } from "./lib/wishlistSales";
import { DialogOverlay } from "./components/ui/DialogOverlay";
import { UpdateChangelogDialog } from "./components/ui/UpdateChangelogDialog";
import {
  LAST_SEEN_VERSION_STORAGE_KEY,
  changelogEntriesForUpgrade,
  previousChangelogVersion,
  type ChangelogEntry,
} from "./lib/changelog";
import { useShallow } from "zustand/react/shallow";
import { WarningCircle, ArrowCounterClockwise, GameController, CloudArrowDown, X, Gear, WifiSlash } from "@phosphor-icons/react";

const SetupWizard = lazy(() => import("./components/setup/SetupWizard").then((m) => ({ default: m.SetupWizard })));
const OnboardingTour = lazy(() => import("./components/ui/OnboardingTour").then((m) => ({ default: m.OnboardingTour })));
const SettingsPage = lazy(() => import("./components/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })));

const DEFAULT_LIBRARY_REFRESH_INTERVAL_MINUTES = 30;
const MIN_LIBRARY_REFRESH_INTERVAL_MINUTES = 5;

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  private unlistenClose?: () => void;

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("React crash:", error, info.componentStack);
    void appLog.error("React crash", {
      error: error.message,
      componentStack: info.componentStack,
    });
    if (!this.unlistenClose) {
      this.unlistenClose = scopedListener("repressurizer-close-requested", () => {
        void quitApp();
      });
    }
  }

  componentWillUnmount() {
    this.unlistenClose?.();
    this.unlistenClose = undefined;
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-repressurizer-bg p-8">
          <div className="max-w-lg text-center animate-fade-in">
            <WarningCircle size={48} weight="duotone" className="mx-auto mb-4 text-repressurizer-danger" />
            <h2 className="mb-2 text-lg font-medium text-white tracking-tight">
              Something went wrong
            </h2>
            <pre className="mb-6 max-h-40 overflow-auto rounded-xl bg-repressurizer-surface p-4 text-left font-mono text-xs text-repressurizer-text-muted border border-repressurizer-border">
              {this.state.error.message}
            </pre>
            <button
              onClick={() => {
                this.unlistenClose?.();
                this.unlistenClose = undefined;
                this.setState({ error: null });
              }}
              className="btn-press inline-flex items-center gap-2 rounded-lg bg-repressurizer-accent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover focus-ring"
            >
              <ArrowCounterClockwise size={16} weight="bold" />
              Try Again
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function LoadingScreen() {
  const t = useT();
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-repressurizer-bg">
      <div className="text-center animate-fade-in">
        <GameController size={48} weight="duotone" className="mx-auto mb-4 text-repressurizer-accent animate-breathe" />
        <h2 className="mb-1.5 text-lg font-medium text-white tracking-tight">
          {t("app.loading")}
        </h2>
        <p className="text-sm text-repressurizer-text-muted">
          {t("app.loading.sub")}
        </p>
        <div className="mx-auto mt-6 h-1 w-48 overflow-hidden rounded-full bg-repressurizer-surface">
          <div className="skeleton h-full w-full" />
        </div>
      </div>
    </div>
  );
}

function ErrorScreen({
  error,
  cachedOfflineCount,
  enteringOffline,
  onRetry,
  onContinueOffline,
  onOpenSettings,
  onResetSetup,
}: {
  error: string;
  cachedOfflineCount: number | null;
  enteringOffline: boolean;
  onRetry: () => void;
  onContinueOffline: () => void;
  onOpenSettings: () => void;
  onResetSetup: () => void;
}) {
  const t = useT();
  const [confirmReset, setConfirmReset] = useState(false);

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-repressurizer-bg p-6">
      <div className="w-full max-w-lg text-center animate-fade-in">
        <WarningCircle size={48} weight="duotone" className="mx-auto mb-4 text-repressurizer-danger" />
        <h2 className="mb-2 text-lg font-medium text-white tracking-tight">
          {t("app.error.loadFailed")}
        </h2>
        <p className="mb-6 rounded-xl border border-repressurizer-border bg-repressurizer-surface/70 px-4 py-3 text-sm text-repressurizer-text-muted leading-relaxed break-words">
          {error}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onRetry}
            className="btn-press inline-flex items-center gap-2 rounded-lg bg-repressurizer-accent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover focus-ring"
          >
            <ArrowCounterClockwise size={16} weight="bold" />
            {t("common.retry")}
          </button>
          <button
            type="button"
            onClick={onContinueOffline}
            disabled={enteringOffline}
            className="btn-press inline-flex items-center gap-2 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-surface-hover disabled:opacity-50 focus-ring"
          >
            <WifiSlash size={16} weight="bold" />
            {cachedOfflineCount && cachedOfflineCount > 0
              ? t("app.error.continueOfflineCached", { count: cachedOfflineCount })
              : t("app.error.continueOffline")}
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-press inline-flex items-center gap-2 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-surface-hover focus-ring"
          >
            <Gear size={16} weight="bold" />
            {t("settings.title")}
          </button>
        </div>
        <div className="mt-5">
          {confirmReset ? (
            <div className="mx-auto max-w-md rounded-xl border border-repressurizer-danger/30 bg-repressurizer-danger/8 p-4 text-left">
              <p className="text-xs leading-relaxed text-repressurizer-text-muted">
                {t("settings.reset.confirm")}
              </p>
              <div className="mt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="btn-press rounded-lg border border-repressurizer-border bg-repressurizer-surface px-3 py-1.5 text-xs font-medium text-repressurizer-text transition-colors hover:bg-repressurizer-surface-hover focus-ring"
                >
                  {t("common.cancel")}
                </button>
                <button
                  type="button"
                  onClick={onResetSetup}
                  className="btn-press rounded-lg bg-repressurizer-danger px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-repressurizer-danger/90 focus-ring"
                >
                  {t("app.error.resetSetup")}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="btn-press rounded-md px-2 py-1 text-xs font-medium text-repressurizer-text-faint transition-colors hover:text-repressurizer-text focus-ring"
            >
              {t("app.error.resetSetup")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Commands may originate in the grid, diary or shelves. Keep the listener
// mounted across those views and discard the selection on account changes.
const GameDetail = lazy(() => import("./components/games/game-detail/GameDetailPage").then(m => ({ default: m.GameDetailPage })));
function RequestedGameDetail() {
  const [id, setId] = useState<number | null>(null);
  const game = useGameStore(s => id === null ? undefined : s.games[id]);
  useEffect(() => {
    const openGame = (event: Event) => {
      const appId = Number((event as CustomEvent<{appId?: number}>).detail?.appId);
      if (useGameStore.getState().games[appId]) setId(appId);
    };
    window.addEventListener("repressurizer-open-game", openGame);
    return () => window.removeEventListener("repressurizer-open-game", openGame);
  }, []);
  return game ? <Suspense fallback={null}><GameDetail game={game} onClose={() => setId(null)} /></Suspense> : null;
}

const LibraryTool = lazy(() => import("./components/studio/LibraryTool"));
function AppContent() {
  const settings = useSettingsStore(useShallow((state) => ({
    setupComplete: state.setupComplete,
    apiKey: state.apiKey,
    steamId3: state.steamId3,
    steamId64: state.steamId64,
    steamPersonaName: state.steamPersonaName,
    autoRefreshLibraryEnabled: state.autoRefreshLibraryEnabled,
    libraryAutoRefreshIntervalMinutes: state.libraryAutoRefreshIntervalMinutes,
    checkUpdatesOnStartup: state.checkUpdatesOnStartup,
    updateAutoCheckIntervalHours: state.updateAutoCheckIntervalHours,
    updateChannel: state.updateChannel,
    automationPublishEnabled: state.automationPublishEnabled,
    automationPublishUrl: state.automationPublishUrl,
    showFilterBar: state.showFilterBar,
    showDiary: state.showDiary,
    diaryFinishedPrompts: state.diaryFinishedPrompts,
    startOnLoginMode: state.startOnLoginMode,
    setSettings: state.setSettings,
    reset: state.reset,
  })));
  const t = useT();
  const activeCategory = useCategoryStore((state) => state.activeCategory);
  const setActiveCategory = useCategoryStore((state) => state.setActiveCategory);
  const gameCount = useGameStore((s) => Object.keys(s.games).length);
  const setGames = useGameStore((s) => s.setGames);
  const setInstalledAppIds = useGameStore((s) => s.setInstalledAppIds);
  const hydrateDetailsCache = useGameStore((s) => s.hydrateDetailsCache);
  const hydrateHltbCache = useHltbStore((s) => s.hydrateCache);
  const hydrateFailedCache = useFailedGamesStore((s) => s.hydrateCache);
  const hydrateFriends = useFriendsStore((s) => s.hydrate);
  const hydrateWishlist = useWishlistStore((s) => s.hydrate);
  const hydrateAchievements = useAchievementsStore((s) => s.hydrate);
  const hydrateStatuses = useStatusStore((s) => s.hydrate);
  const hydrateNotes = useNotesStore((s) => s.hydrate);
  const hydrateTags = useTagsStore((s) => s.hydrate);
  const hydrateReviews = useReviewStore((s) => s.hydrate);
  const hydrateHltbIgnored = useHltbIgnoredStore((s) => s.hydrate);
  const hydrateFamily = useFamilyStore((s) => s.hydrate);
  const hydratePlayHistory = usePlayHistoryStore((s) => s.hydrate);
  const hydrateSteamAppIndex = useSteamAppIndexStore((s) => s.hydrate);
  const hydrateSteamRatings = useSteamRatingsStore((s) => s.hydrateCache);
  const hydrateAppNames = useAppNameOverrideStore((s) => s.hydrate);
  const hydrateProviderHealth = useProviderHealthStore((s) => s.hydrate);
  const hydrateEntityJournal = useEntityJournalStore((s) => s.hydrate);
  const hydrateLibraryInbox = useLibraryInboxStore((s) => s.hydrate);
  const hydrateCollectionTimeMachine = useCollectionTimeMachineStore((s) => s.hydrate);
  const hydrateConflictResolver = useConflictResolverStore((s) => s.hydrate);
  const hydrateProfiles = useProfileStore((s) => s.hydrate);
  const hydrateProfileSync = useProfileSyncStore((s) => s.hydrate);
  const hydrateStoragePlanner = useStoragePlannerStore((s) => s.hydrate);
  const hydrateDeckPacks = useDeckPackStore((s) => s.hydrate);
  const hydrateCommunityPacks = useCommunityRulePackStore((s) => s.hydrate);
  const hydrateMetadataHealth = useMetadataHealthStore((s) => s.hydrate);
  const hydrateAppIdImports = useAppIdImportStore((s) => s.hydrate);
  const hydrateProtonDb = useProtonDbStore((s) => s.hydrate);
  const hydrateCustomArtwork = useCustomArtworkStore((s) => s.hydrate);
  const profileSync = useProfileSyncStore(useShallow((state) => ({ hydrated: state.hydrated, folder: state.folder, automatic: state.automatic, paused: state.paused, intervalMinutes: state.intervalMinutes, lastSyncAt: state.lastSyncAt })));
  const hydrateSettingsFromDisk = useSettingsStore((s) => s.hydrateFromDisk);
  const setCollections = useCategoryStore((s) => s.setCollections);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState("");
  const [cachedOfflineCount, setCachedOfflineCount] = useState<number | null>(null);
  const [enteringOffline, setEnteringOffline] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const toast = useToastStore;
  const checkingUpdatesRef = useRef(false);
  const lastUpdateCheckAtRef = useRef(0);
  const availableUpdateRef = useRef<Update | null>(null);
  const installingUpdateRef = useRef(false);
  const checkForUpdatesRef = useRef<(notify?: boolean) => Promise<void>>(async () => {});
  const installUpdateRef = useRef<() => Promise<void>>(async () => {});
  const reloadLibraryRef = useRef<(notify?: boolean, startupBackup?: boolean) => Promise<void>>(async () => {});
  const publishAutomationRef = useRef<(notify?: boolean, force?: boolean) => Promise<void>>(async () => {});
  const libraryRefreshRunningRef = useRef(false);
  const pendingReloadAfterBusyRef = useRef(false);
  const libraryLoadSeqRef = useRef(0);
  const criticalCacheRef = useRef<{ generation: number; ready: Promise<void> } | null>(null);
  const ensureCriticalCaches = () => {
    const generation = runtimeGeneration();
    if (criticalCacheRef.current?.generation !== generation) {
      const ready = Promise.all([
        hydrateDetailsCache(), hydrateHltbCache(), hydrateFailedCache(),
        hydrateHltbIgnored(), hydrateSteamRatings(), hydrateAppNames(),
        hydrateSteamAppIndex(), hydrateStatuses(), hydrateTags(), hydrateReviews(),
      ]).then(() => {});
      criticalCacheRef.current = { generation, ready };
    }
    return criticalCacheRef.current!.ready;
  };
  const libraryResumeRefreshStateRef = useRef<LibraryResumeRefreshState>({
    hiddenAt: null,
    lastRequestedAt: 0,
  });

  const [showOnboarding, setShowOnboarding] = useState(false);
  const [showCloseChoice, setShowCloseChoice] = useState(false);
  const [showRecoverySettings, setShowRecoverySettings] = useState(false);
  const recoverySettingsSnapshotRef = useRef<{
    apiKey: string;
    steamId64: string;
    steamPath: string;
    proxySettings: string;
  } | null>(null);
  const [startupContext, setStartupContext] = useState<StartupContext | null>(null);
  const [windowActivated, setWindowActivated] = useState(false);
  const [settingsHydrated, setSettingsHydrated] = useState(false);
  const [showKanbanFooterTip, setShowKanbanFooterTip] = useState(false);
  const [updateChangelog, setUpdateChangelog] = useState<{
    previousVersion: string;
    currentVersion: string;
    entries: ChangelogEntry[];
  } | null>(null);
  const versionCheckCompletedRef = useRef(false);

  const automationPublishConfigured =
    settings.automationPublishEnabled && settings.automationPublishUrl.trim().length > 0;
  const quietTrayStartup =
    startupContext?.launchedFromAutostart === true &&
    (settings.startOnLoginMode ?? "tray") !== "window" &&
    !automationPublishConfigured;
  const interactiveStartupReady = startupContext !== null && (!quietTrayStartup || windowActivated);

  const shouldNotifyDesktop = (userInitiated = false, isError = false) =>
    useSettingsStore.getState().desktopNotifications !== false && (userInitiated || isError);

  const sendWorkflowNotification = async (
    body: string,
    userInitiated = false,
    isError = false
  ) => {
    if (!shouldNotifyDesktop(userInitiated, isError)) return;
    await notifyDesktop({
      body,
      enabled: true,
      requestPermissionOnDemand: userInitiated,
    });
  };

  checkForUpdatesRef.current = async (notify = false) => {
    if (import.meta.env.VITE_LOCAL_PREVIEW === "1") {
      if (notify) useToastStore.getState().info("Offline preview · Aggiornamenti disattivati");
      return;
    }
    if (startupContext?.updaterCanInstall === false) {
      if (notify) toast.getState().info(t(manualUpdateMessageKey(startupContext.updaterKind)));
      return;
    }
    if (checkingUpdatesRef.current) {
      if (notify) toast.getState().info(t("settings.updates.checking"));
      return;
    }
    if (availableUpdateRef.current) {
      if (notify) {
        const message = t("settings.updates.available", { version: availableUpdateRef.current.version });
        toast.getState().info(message);
        await sendWorkflowNotification(message, true);
      }
      return;
    }

    checkingUpdatesRef.current = true;
    lastUpdateCheckAtRef.current = Date.now();
    try {
      if (!startupContext?.updaterTarget) {
        throw new Error(t("settings.updates.targetUnavailable"));
      }
      const update = await checkForAppUpdate(
        startupContext.updaterTarget,
        settings.updateChannel ?? "stable"
      );
      availableUpdateRef.current = update;
      setAvailableUpdate(update);
      if (notify) {
        const message = update
          ? t("settings.updates.available", { version: update.version })
          : t("settings.updates.current");
        toast.getState()[update ? "info" : "success"](message);
        await sendWorkflowNotification(message, true);
      }
    } catch (e) {
      if (notify) {
        const message = t("settings.updates.checkFailed", { error: String(e) });
        toast.getState().error(message);
        await sendWorkflowNotification(message, true, true);
      }
    } finally {
      checkingUpdatesRef.current = false;
    }
  };

  // Apply saved accent color and theme on startup
  const accentColor = useSettingsStore((s) => s.accentColor);
  const theme = useSettingsStore((s) => s.theme);
  useEffect(() => { applyAccentColor(accentColor); }, [accentColor]);
  useEffect(() => { applyTheme(theme ?? "dark"); }, [theme]);
  useEffect(() => {
    availableUpdateRef.current = null;
    setAvailableUpdate(null);
  }, [settings.updateChannel]);

  useEffect(() => {
    if (!settings.showDiary && activeCategory === "diary") {
      setActiveCategory("all");
    }
  }, [activeCategory, setActiveCategory, settings.showDiary]);

  useEffect(() => {
    if (activeCategory !== "diary" || !settings.showDiary) setShowKanbanFooterTip(false);
  }, [activeCategory, settings.showDiary]);

  useEffect(() => {
    hydrateSettingsFromDisk()
      .catch(() => {})
      .finally(() => setSettingsHydrated(true));
  }, [hydrateSettingsFromDisk]);

  const diaryAutoBackupRef = useRef(false);
  useEffect(() => {
    if (!settingsHydrated || diaryAutoBackupRef.current) return;
    diaryAutoBackupRef.current = true;
    void (async () => {
      try {
        await useDiaryStore.getState().hydrate();
        const diary = useDiaryStore.getState();
        const hasData = Object.keys(diary.journal).length > 0 || diary.pages.length > 0 || Object.keys(diary.achievements).length > 0;
        if (!hasData) return;
        const backups = await listDiaryBackups();
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        if (!backups.some((backup) => backup.created_at_ms > weekAgo)) {
          await createDiaryBackup("Weekly auto-backup");
        }
        const rotated = await listDiaryBackups();
        const autos = rotated.filter((backup) => backup.description === "Auto-backup" || backup.description === "Weekly auto-backup" || backup.description === "Daily auto-backup");
        for (const stale of autos.slice(10)) {
          await deleteDiaryBackup(stale.name).catch(() => {});
        }
      } catch {
        // Backup failures must never block startup.
      }
    })();
  }, [settingsHydrated]);

  useEffect(() => {
    if (!settingsHydrated || !interactiveStartupReady || versionCheckCompletedRef.current) return;
    versionCheckCompletedRef.current = true;

    try {
      const storedVersion = window.localStorage.getItem(LAST_SEEN_VERSION_STORAGE_KEY);
      const previousVersion = storedVersion
        ?? (settings.setupComplete ? previousChangelogVersion(__APP_VERSION__) : null);
      window.localStorage.setItem(LAST_SEEN_VERSION_STORAGE_KEY, __APP_VERSION__);
      if (!previousVersion) return;

      const entries = changelogEntriesForUpgrade(previousVersion, __APP_VERSION__);
      if (entries.length > 0) {
        setUpdateChangelog({
          previousVersion,
          currentVersion: __APP_VERSION__,
          entries,
        });
      }
    } catch {
      // A disabled WebView storage backend should not block application startup.
    }
  }, [interactiveStartupReady, settings.setupComplete, settingsHydrated]);

  useEffect(() => {
    let cancelled = false;
    getStartupContext()
      .then((context) => {
        if (cancelled) return;
        const next = context ?? {
          launchedFromAutostart: false,
          mainWindowCreated: true,
          updaterKind: "unsupported" as const,
          updaterCanInstall: false,
          updaterTarget: null,
        };
        setStartupContext(next);
        if (!next.launchedFromAutostart || next.mainWindowCreated) {
          setWindowActivated(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setStartupContext({
          launchedFromAutostart: false,
          mainWindowCreated: true,
          updaterKind: "unsupported",
          updaterCanInstall: false,
          updaterTarget: null,
        });
        setWindowActivated(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const publishAutomationFromStores = async (notify = false, force = false) => {
    const currentSettings = useSettingsStore.getState();
    const settingsStore = useSettingsStore.getState();

    if (!currentSettings.automationPublishUrl.trim()) {
      const message = t("settings.automationExport.skippedNotConfigured");
      settingsStore.setSettings(automationPublishStatusPatch(settingsStore, "skipped", message));
      if (notify) toast.getState().warning(message);
      await appLog.info("Automation export skipped: not configured");
      await sendWorkflowNotification(message, notify);
      return;
    }

    if (!force && !automationPublishDue(currentSettings)) return;

    const gameState = useGameStore.getState();
    const categoryState = useCategoryStore.getState();
    const hltbState = useHltbStore.getState();
    const achievementsState = useAchievementsStore.getState();
    const wishlistState = useWishlistStore.getState();
    const familyState = useFamilyStore.getState();
    if (Object.keys(gameState.games).length === 0 || categoryState.collections.length === 0) {
      const message = t("settings.automationExport.skippedNoData");
      settingsStore.setSettings(automationPublishStatusPatch(settingsStore, "skipped", message));
      if (notify) toast.getState().warning(message);
      await appLog.info("Automation export skipped: no library data");
      await sendWorkflowNotification(message, notify);
      return;
    }

    const context = {
      settings: currentSettings,
      games: gameState.games,
      collections: categoryState.collections,
      details: gameState.details,
      hltbData: hltbState.data,
      achievements: achievementsState.summaries,
      wishlistItems: wishlistState.items,
      wishlistLastFetched: wishlistState.lastFetched,
      familyApps: familyState.apps,
      familyAuthUsed: familyState.authUsed,
      familyOwnerSteamId: familyState.ownerSteamId,
      familyLastFetched: familyState.lastFetched,
      appVersion: __APP_VERSION__,
    };
    const snapshot = buildAutomationSnapshotFromContext(context);
    if (!force && snapshot.checksum === currentSettings.automationPublishLastChecksum) {
      const message = t("settings.automationExport.skippedUnchanged");
      settingsStore.setSettings(automationPublishStatusPatch(settingsStore, "skipped", message));
      if (notify) toast.getState().info(message);
      await appLog.info("Automation export skipped: unchanged snapshot", {
        checksum: snapshot.checksum,
      });
      await sendWorkflowNotification(message, notify);
      return;
    }

    try {
      const result = await publishAutomationSnapshot(context);
      const message = t("settings.automationExport.published", { status: result.http.status });
      settingsStore.setSettings({
        automationPublishLastChecksum: result.snapshot.checksum,
        automationPublishLastPublishedAt: new Date().toISOString(),
        ...automationPublishStatusPatch(settingsStore, "success", message, result.http.status),
      });
      if (notify) toast.getState().success(message);
      await appLog.info("Automation export published", {
        status: result.http.status,
        checksum: result.snapshot.checksum,
      });
      await sendWorkflowNotification(message, notify);
    } catch (error) {
      const message = t("settings.automationExport.failed", { error: String(error) });
      settingsStore.setSettings(automationPublishStatusPatch(settingsStore, "failed", message));
      if (notify) toast.getState().error(message);
      await appLog.error("Automation export failed", { error: String(error) });
      await sendWorkflowNotification(message, notify, true);
      throw error;
    }
  };

  const requestLibraryRefreshAfterResume = () => {
    const nextState = requestLibraryRefreshOnResume(
      libraryResumeRefreshStateRef.current,
      Date.now(),
    );
    if (!nextState) return false;
    libraryResumeRefreshStateRef.current = nextState;
    void reloadLibraryRef.current(false).catch(() => {});
    return true;
  };

  const requestUpdateCheckAfterResume = () => {
    const currentSettings = useSettingsStore.getState();
    if (
      !currentSettings.setupComplete ||
      currentSettings.checkUpdatesOnStartup === false ||
      !shouldCheckForAppUpdateAfterResume(
        lastUpdateCheckAtRef.current,
        Date.now(),
        currentSettings.updateAutoCheckIntervalHours,
      )
    ) return;
    void checkForUpdatesRef.current(false);
  };

  const reloadLibraryFromStores = async (notify = false, startupBackup = false) => {
    const currentSettings = useSettingsStore.getState();
    if (!currentSettings.setupComplete) return;
    if (libraryRefreshRunningRef.current) {
      pendingReloadAfterBusyRef.current = true;
      return;
    }

    const operation = captureCollectionOperation();
    const loadSeq = ++libraryLoadSeqRef.current;
    libraryRefreshRunningRef.current = true;
    setReloading(true);
    setReloadError("");
    try {
      await ensureCriticalCaches();
      if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
      if (!useLibraryInboxStore.getState().hydrated) {
        await useLibraryInboxStore.getState().hydrate();
      }
      const previousGameIds = new Set(Object.keys(useGameStore.getState().games).map(Number));
      const [games, collections, installedAppIds] = await Promise.all([
        fetchLibrary(currentSettings.apiKey, currentSettings.steamId64),
        loadCollections(currentSettings.steamPath, currentSettings.steamId3),
        loadInstalledLibrary(currentSettings.steamPath).catch(() => null),
        useFamilyStore.getState().hydrate(),
        useAppNameOverrideStore.getState().hydrate(),
        useAppIdImportStore.getState().hydrate(),
      ]);
      if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
      if (games.length > 0 && currentSettings.steamId64) {
        void saveOwnedGamesCache(currentSettings.steamId64, games);
      }
      const replaceCollections = canReplaceCollections(operation);
      const sourceCollections = replaceCollections ? collections : useCategoryStore.getState().collections;
      useProviderHealthStore.getState().record("steam-library", "success");
      const familyGames = useFamilyStore.getState().sharedGamesAsOwned();
      const cachedDetails = useGameStore.getState().details;
      const appIndex = useSteamAppIndexStore.getState().data;
      const resolvedCollections = replaceCollections ? reconcileLinkedAppIdImports(
        sourceCollections,
        games.map((game) => game.appid),
        useAppIdImportStore.getState().batches,
      ) : sourceCollections;
      const mergedGames = mergeCollectionOnlyGames(
        [...games, ...familyGames],
        resolvedCollections,
        cachedDetails,
        appIndex,
        useAppNameOverrideStore.getState().resolveName
      );
      const newGameCount =
        previousGameIds.size > 0
          ? mergedGames.filter((game) => !previousGameIds.has(game.appid)).length
          : 0;
      console.log("Reloaded:", mergedGames.length, "games,", resolvedCollections.length, "collections");
      void appLog.info("Steam library refreshed", {
        games: mergedGames.length,
        collections: collections.length,
        newGames: newGameCount,
      });
      setGames(mergedGames);
      setInstalledAppIds(installedAppIds);
      usePlayHistoryStore.getState().observeLibrary(mergedGames);
      if (replaceCollections) {
        setCollections(collections);
        if (resolvedCollections !== collections) {
          useCategoryStore.getState().applyImportedCollections(resolvedCollections, "import");
        }
      }
      const familyState = useFamilyStore.getState();
      useLibraryInboxStore.getState().observe({
        games: Object.fromEntries(mergedGames.map((game) => [game.appid, game])),
        steamLibraryAppIds: games.map((game) => game.appid),
        installedAppIds,
        familyAppIds: familyGames.map((game) => game.appid),
        familyObservedAt: familyState.lastFetched,
        collections: resolvedCollections,
        details: useGameStore.getState().details,
        detailsMaxAgeDays: currentSettings.detailsCacheMaxAgeDays,
        ignoredDetailFails: useFailedGamesStore.getState().fails,
        hltbData: useHltbStore.getState().data,
        hltbTimeMode: currentSettings.hltbTimeMode,
        statuses: useStatusStore.getState().statuses,
        diaryEntries: useDiaryStore.getState().entries,
      });
      useLibraryInboxStore.getState().observeProviderHealth(useProviderHealthStore.getState().providers);
      useSteamAppIndexStore.getState().ensureFresh(currentSettings.apiKey).then(() => {
        if (!isCurrentProfile(operation)) return;
        const current = Object.values(useGameStore.getState().games);
        if (current.length > 0) useGameStore.getState().setGames(current);
      }).catch(() => {});

      if (!currentSettings.onboardingComplete) {
        setShowOnboarding(true);
      }

      if (startupBackup && currentSettings.steamPath && currentSettings.steamId3) {
        createManualBackup(currentSettings.steamPath, currentSettings.steamId3, "Auto-backup on startup").catch(() => {});
      }

      const cacheMode = currentSettings.libraryRefreshCacheMode ?? "full";
      if (cacheMode !== "none") {
        void startCachePreparation(cacheMode).catch((error) => {
          console.warn("[Library] Cache preparation after refresh failed:", error);
        });
      }

      if (notify) toast.getState().success("Steam library refreshed.");
      if (notify) await sendWorkflowNotification("Steam library refreshed.", true);
      if (!notify && newGameCount > 0 && currentSettings.autoRefreshLibraryEnabled) {
        const message = t("settings.libraryAutoRefresh.found", { count: newGameCount });
        toast.getState().info(message);
        await sendWorkflowNotification(message, true);
      }
    } catch (e) {
      if (!isCurrentProfile(operation)) return;
      useProviderHealthStore.getState().recordError("steam-library", e);
      useLibraryInboxStore.getState().observeProviderHealth(useProviderHealthStore.getState().providers);
      void appLog.error("Steam library refresh failed", { error: String(e) });
      setReloadError(String(e));
      toast.getState().error(`Failed to load library: ${e}`);
      await sendWorkflowNotification(`Failed to load library: ${e}`, notify, true);
    } finally {
      libraryRefreshRunningRef.current = false;
      setReloading(false);
      if (pendingReloadAfterBusyRef.current) {
        pendingReloadAfterBusyRef.current = false;
        void reloadLibraryRef.current(false, false);
      }
    }
  };

  useEffect(() => {
    reloadLibraryRef.current = reloadLibraryFromStores;
    publishAutomationRef.current = publishAutomationFromStores;
  });

  useEffect(() => {
    if (!interactiveStartupReady || settings.steamPersonaName || !settings.apiKey || !settings.steamId64) return;
    fetchPlayerSummary(settings.apiKey, settings.steamId64)
      .then((summary) => {
        if (summary.personaname) {
          settings.setSettings({ steamPersonaName: summary.personaname });
        }
      })
      .catch(() => {});
  }, [interactiveStartupReady, settings.steamPersonaName, settings.apiKey, settings.steamId64]);

  useEffect(() => scopedListener("repressurizer-close-requested", () => setShowCloseChoice(true)), []);

  useEffect(() => {
    const handleHidden = () => {
      libraryResumeRefreshStateRef.current = markLibraryWindowHidden(
        libraryResumeRefreshStateRef.current,
        Date.now(),
      );
    };
    const handleShown = () => {
      setWindowActivated(true);
      if (requestLibraryRefreshAfterResume()) {
        requestUpdateCheckAfterResume();
      }
    };
    const unlistenShown = scopedListener("repressurizer-window-shown", handleShown);
    const unlistenHidden = scopedListener("repressurizer-window-hidden", handleHidden);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") handleHidden();
      else requestLibraryRefreshAfterResume();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      unlistenShown?.();
      unlistenHidden?.();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const register = <T,>(event: string, handler: (event: { payload: T }) => void) => {
      listen<T>(event, handler)
        .then((fn) => {
          if (disposed) {
            fn();
          } else {
            unlisteners.push(fn);
          }
        })
        .catch(() => {});
    };

    register("repressurizer-refresh-library-requested", () => {
      void reloadLibraryRef.current(true).catch(() => {});
    });

    register("repressurizer-publish-automation-requested", () => {
      void publishAutomationRef.current(true, true).catch(() => {});
    });

    register("repressurizer-update-action-requested", () => {
      void (async () => {
        if (availableUpdateRef.current) {
          await installUpdateRef.current();
          return;
        }
        await checkForUpdatesRef.current(true);
      })().catch(() => {});
    });

    register<{ level: "success" | "error" | "warning" | "info"; message: string }>(
      "repressurizer-tray-message",
      ({ payload }) => {
        const level =
          payload.level === "warning" || payload.level === "info" || payload.level === "error"
            ? payload.level
            : "success";
        toast.getState()[level](payload.message);
      }
    );

    register("repressurizer-settings-updated", () => {
      void hydrateSettingsFromDisk().catch(() => {});
    });

    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    if (
      startupContext === null ||
      !startupContext.updaterCanInstall ||
      !settings.setupComplete ||
      settings.checkUpdatesOnStartup === false
    ) return;
    const intervalHours = Math.max(
      MIN_UPDATE_CHECK_INTERVAL_HOURS,
      settings.updateAutoCheckIntervalHours || DEFAULT_UPDATE_CHECK_INTERVAL_HOURS
    );
    const runCheck = () => void checkForUpdatesRef.current(false);
    const timer = window.setTimeout(runCheck, 7000);
    const interval = window.setInterval(runCheck, intervalHours * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
    };
  }, [startupContext, settings.setupComplete, settings.checkUpdatesOnStartup, settings.updateAutoCheckIntervalHours, settings.updateChannel]);

  useEffect(() => {
    if (!settings.setupComplete || settings.autoRefreshLibraryEnabled !== true) return;
    const intervalMinutes = Math.max(
      MIN_LIBRARY_REFRESH_INTERVAL_MINUTES,
      settings.libraryAutoRefreshIntervalMinutes || DEFAULT_LIBRARY_REFRESH_INTERVAL_MINUTES
    );
    const interval = window.setInterval(() => {
      void reloadLibraryRef.current(false).catch(() => {});
    }, intervalMinutes * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [settings.setupComplete, settings.autoRefreshLibraryEnabled, settings.libraryAutoRefreshIntervalMinutes]);

  const installUpdate = async () => {
    const update = availableUpdateRef.current;
    if (!update || installingUpdateRef.current) return;
    installingUpdateRef.current = true;
    setInstallingUpdate(true);
    try {
      await flushPersistence();
      await update.downloadAndInstall();
      await relaunch();
    } catch (e) {
      toast.getState().error(t("settings.updates.installFailed", { error: String(e) }));
      installingUpdateRef.current = false;
      setInstallingUpdate(false);
    }
  };
  installUpdateRef.current = installUpdate;

  useEffect(() => {
    const run = () => void checkWishlistSales();
    const initial = window.setTimeout(run, 20000);
    const timer = window.setInterval(run, 6 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (interactiveStartupReady) return watchInboxMetadata();
  }, [interactiveStartupReady]);

  // Achievement requests often finish well after the library refresh. Reconcile
  // once at the end of each run, without refreshing Steam or writing per game.
  useEffect(() => {
    if (!interactiveStartupReady) return;
    return useBackgroundFetchStore.subscribe((current, previous) => {
      if (!previous.achievementsRunning || current.achievementsRunning) return;
      const inbox = useLibraryInboxStore.getState();
      const record = useProviderHealthStore.getState().providers["steam-achievements"];
      if (inbox.hydrated && record) inbox.observeProviderHealth({ "steam-achievements": record });
    });
  }, [interactiveStartupReady]);

  // Load cached data from Rust file cache on startup
  useEffect(() => {
    if (!interactiveStartupReady) return;
    void ensureCriticalCaches();
    hydrateFriends();
    hydrateWishlist();
    hydrateAchievements();
    hydrateNotes();
    hydrateFamily();
    hydratePlayHistory();
    void Promise.all([hydrateProviderHealth(), hydrateLibraryInbox()]).then(() => {
      useLibraryInboxStore.getState().observeProviderHealth(useProviderHealthStore.getState().providers);
    });
    hydrateEntityJournal();
    hydrateCollectionTimeMachine();
    hydrateConflictResolver();
    hydrateProfiles();
    hydrateProfileSync();
    hydrateStoragePlanner();
    hydrateDeckPacks();
    hydrateCommunityPacks();
    hydrateMetadataHealth();
    hydrateAppIdImports();
    hydrateProtonDb();
    hydrateCustomArtwork();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactiveStartupReady]);

  useEffect(() => {
    if (!interactiveStartupReady || !profileSync.hydrated || !profileSync.automatic || profileSync.paused || !profileSync.folder) return;
    const run = () => { void useProfileSyncStore.getState().syncNow().catch(() => {}); };
    const elapsed = Date.now() - (profileSync.lastSyncAt ?? 0);
    const intervalMs = Math.max(5, profileSync.intervalMinutes) * 60_000;
    const timeout = window.setTimeout(run, Math.max(0, intervalMs - elapsed));
    const interval = window.setInterval(run, intervalMs);
    return () => { window.clearTimeout(timeout); window.clearInterval(interval); };
  }, [interactiveStartupReady, profileSync.automatic, profileSync.folder, profileSync.hydrated, profileSync.intervalMinutes, profileSync.lastSyncAt, profileSync.paused]);

  useEffect(() => {
    if (!interactiveStartupReady) return;
    let previousReference = useCategoryStore.getState().collections;
    let previous = previousReference;
    return useCategoryStore.subscribe((state) => {
      if (state.collections === previousReference) return;
      const before = previous;
      previousReference = state.collections;
      previous = state.collections;
      // The first Steam load establishes a baseline. Treating [] -> library as
      // a change made every launch claim that every collection/game was added.
      if (before.length === 0 && state._lastChangeOrigin === "steam") return;
      useCollectionTimeMachineStore.getState().recordTransition({
        before,
        after: state.collections,
        origin: state._lastChangeOrigin,
        steamAccountId: settings.steamId64 || settings.steamId3 || "unknown",
        steamLibraryPath: useSettingsStore.getState().steamPath,
      });
    });
  }, [interactiveStartupReady, settings.steamId3, settings.steamId64]);

  // Disable transitions during window resize to prevent layout thrashing
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const onResize = () => {
      document.body.classList.add("resizing");
      clearTimeout(timer);
      timer = setTimeout(() => document.body.classList.remove("resizing"), 150);
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => e.preventDefault();
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || isEditingText(e.target)) return;
      const store = useCategoryStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        store.undo();
      } else if (
        ((e.ctrlKey || e.metaKey) && e.key === "y") ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "Z")
      ) {
        e.preventDefault();
        store.redo();
      }
      // Ctrl+F to focus search
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        const input = document.querySelector<HTMLInputElement>("[data-search-input]");
        input?.focus();
        input?.select();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  const openRecoverySettings = () => {
    if (!recoverySettingsSnapshotRef.current) {
      const current = useSettingsStore.getState();
      recoverySettingsSnapshotRef.current = {
        apiKey: current.apiKey,
        steamId64: current.steamId64,
        steamPath: current.steamPath,
        proxySettings: JSON.stringify(current.proxySettings),
      };
    }
    setShowRecoverySettings(true);
  };

  const closeRecoverySettings = () => {
    setShowRecoverySettings(false);
    const snapshot = recoverySettingsSnapshotRef.current;
    recoverySettingsSnapshotRef.current = null;
    const current = useSettingsStore.getState();
    if (!snapshot || !current.setupComplete) return;
    const connectionChanged =
      current.apiKey !== snapshot.apiKey ||
      current.steamId64 !== snapshot.steamId64 ||
      current.steamPath !== snapshot.steamPath ||
      JSON.stringify(current.proxySettings) !== snapshot.proxySettings;
    if (connectionChanged && reloadError) {
      void reloadLibraryRef.current(true);
    }
  };

  useEffect(() => {
    if (!settings.setupComplete || !reloadError) {
      setShowRecoverySettings(false);
      recoverySettingsSnapshotRef.current = null;
    }
  }, [settings.setupComplete, reloadError]);

  useEffect(() => {
    if (!settings.setupComplete || !reloadError || gameCount > 0) return;
    return scopedListener("repressurizer-open-settings-requested", openRecoverySettings);
  }, [settings.setupComplete, reloadError, gameCount]);

  useEffect(() => {
    if (!reloadError || gameCount > 0 || !settings.steamId64) {
      setCachedOfflineCount(null);
      return;
    }
    let cancelled = false;
    void loadOwnedGamesCache(settings.steamId64).then((cached) => {
      if (!cancelled) setCachedOfflineCount(cached?.games.length ?? 0);
    });
    return () => { cancelled = true; };
  }, [reloadError, gameCount, settings.steamId64]);

  const handleContinueOffline = async () => {
    if (enteringOffline) return;
    const currentSettings = useSettingsStore.getState();
    const operation = captureCollectionOperation();
    const loadSeq = ++libraryLoadSeqRef.current;
    setEnteringOffline(true);
    try {
      await ensureCriticalCaches();
      if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
      const [cached, collections, installedAppIds] = await Promise.all([
        loadOwnedGamesCache(currentSettings.steamId64),
        loadCollections(currentSettings.steamPath, currentSettings.steamId3).catch(() => []),
        loadInstalledLibrary(currentSettings.steamPath).catch(() => null),
        useFamilyStore.getState().hydrate(),
        useAppNameOverrideStore.getState().hydrate(),
        useAppIdImportStore.getState().hydrate(),
      ]);
      if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
      const cachedDetails = useGameStore.getState().details;
      const appIndex = useSteamAppIndexStore.getState().data;
      const resolveName = useAppNameOverrideStore.getState().resolveName;
      let baseGames = cached?.games ?? [];
      if (baseGames.length === 0 && currentSettings.steamPath && currentSettings.steamId3) {
        const localLicenses = await loadLocalLicenseLibrary(
          currentSettings.steamPath,
          currentSettings.steamId3,
        ).catch(() => []);
        if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
        baseGames = localLicenses.map((entry) => ({
          appid: entry.appid,
          name: resolveName(entry.appid) ?? cachedDetails[entry.appid]?.name ?? appIndex.apps[entry.appid] ?? `App ${entry.appid}`,
          playtime_forever: 0,
          img_icon_url: null,
          rtime_last_played: 0,
        }));
      }
      const familyGames = useFamilyStore.getState().sharedGamesAsOwned();
      const mergedGames = mergeCollectionOnlyGames(
        [...baseGames, ...familyGames],
        collections,
        cachedDetails,
        appIndex,
        resolveName,
      );
      if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
      if (mergedGames.length === 0) {
        toast.getState().error(t("app.error.offlineEmpty"));
        return;
      }
      setGames(mergedGames);
      setInstalledAppIds(installedAppIds);
      setCollections(collections);
      toast.getState().info(t("app.offline.loaded", { count: mergedGames.length }));
    } catch (e) {
      if (!isCurrentProfile(operation) || loadSeq !== libraryLoadSeqRef.current) return;
      toast.getState().error(`Failed to open offline library: ${e}`);
    } finally {
      setEnteringOffline(false);
    }
  };

  useEffect(() => {
    if (interactiveStartupReady && settings.setupComplete && gameCount === 0) {
      void reloadLibraryFromStores(false, true);
    }
  }, [interactiveStartupReady, settings.setupComplete, gameCount, settings.steamId64, settings.steamId3]);

  const closeChoiceDialog = showCloseChoice ? (
    <CloseChoiceDialog
      onMinimize={() => {
        settings.setSettings({ minimizeToTray: true, trayCloseChoiceMade: true });
        setShowCloseChoice(false);
        window.setTimeout(() => void hideMainWindow(), 50);
      }}
      onQuit={() => {
        settings.setSettings({ minimizeToTray: false, trayCloseChoiceMade: true });
        setShowCloseChoice(false);
        window.setTimeout(() => void quitApp(), 50);
      }}
      onCancel={() => setShowCloseChoice(false)}
    />
  ) : null;

  const recoverySettingsDialog = showRecoverySettings ? (
    <Suspense fallback={null}>
      <SettingsPage initialTab="steam" onClose={closeRecoverySettings} />
    </Suspense>
  ) : null;

  let mainContent: ReactNode;
  if (!settings.setupComplete) {
    mainContent = (
      <Suspense fallback={<LoadingScreen />}>
        <SetupWizard />
      </Suspense>
    );
  } else if (reloading && gameCount === 0) {
    mainContent = <LoadingScreen />;
  } else if (reloadError && gameCount === 0) {
    mainContent = (
      <ErrorScreen
        error={reloadError}
        cachedOfflineCount={cachedOfflineCount}
        enteringOffline={enteringOffline}
        onRetry={() => { void reloadLibraryRef.current(true); }}
        onContinueOffline={() => { void handleContinueOffline(); }}
        onOpenSettings={openRecoverySettings}
        onResetSetup={() => {
          setReloadError("");
          settings.reset();
        }}
      />
    );
  } else {
    mainContent = (
      <>
        <div className="flex h-screen flex-col bg-repressurizer-bg text-repressurizer-text">
          <Header
            refreshingLibrary={reloading}
            onRefreshLibrary={() => {
              void reloadLibraryRef.current(true).catch(() => {});
            }}
          />
          {reloadError && gameCount > 0 && (
            <div role="status" className="flex items-center gap-3 border-b border-repressurizer-border px-4 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate" title={reloadError}>{t("app.error.loadFailed")}: {reloadError}</span>
              <button type="button" className="shrink-0" onClick={() => { void reloadLibraryRef.current(true); }}>{t("common.retry")}</button>
            </div>
          )}
          <div className="flex flex-1 overflow-hidden">
            <div className="hidden md:flex">
              <Sidebar />
            </div>
            <main className="flex flex-1 flex-col overflow-hidden">
              {activeCategory === "shelves" ? (
                <Suspense fallback={null}>
                  <LibraryTool id="shelves" onClose={() => useCategoryStore.getState().setActiveCategory("all")} />
                </Suspense>
              ) : activeCategory === "diary" && settings.showDiary ? (
                <Suspense fallback={<LoadingScreen />}><DiaryPage onKanbanVisibilityChange={setShowKanbanFooterTip} /></Suspense>
              ) : (
                <>
                  {settings.showFilterBar !== false && <FilterBar />}
                  <div data-library-scroll className="flex-1 overflow-auto p-4">
                    <GameGrid />
                  </div>
                </>
              )}
            </main>
          </div>
          {availableUpdate && (
            <UpdateBanner
              version={availableUpdate.version}
              installing={installingUpdate}
              onInstall={installUpdate}
              onDismiss={() => {
                availableUpdateRef.current = null;
                setAvailableUpdate(null);
              }}
            />
          )}
          <StatusBar showKanbanTip={showKanbanFooterTip} />
        </div>
        <RequestedGameDetail key={settings.steamId64 || settings.steamId3} />
        {showOnboarding && (
          <Suspense fallback={null}>
            <OnboardingTour
              onComplete={() => {
                setShowOnboarding(false);
                settings.setSettings({ onboardingComplete: true });
              }}
            />
          </Suspense>
        )}
        {settingsHydrated && settings.showDiary && settings.diaryFinishedPrompts && <DiaryFinishPrompt />}
        {updateChangelog && (
          <UpdateChangelogDialog
            previousVersion={updateChangelog.previousVersion}
            currentVersion={updateChangelog.currentVersion}
            entries={updateChangelog.entries}
            onClose={() => setUpdateChangelog(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      {settingsHydrated && settings.setupComplete && <SaveBackupWorker />}
      {mainContent}
      {recoverySettingsDialog}
      {closeChoiceDialog}
    </>
  );
}

function CloseChoiceDialog({
  onMinimize,
  onQuit,
  onCancel,
}: {
  onMinimize: () => void;
  onQuit: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  return (
    <DialogOverlay
      label={t("tray.closeChoice.title")}
      onClose={onCancel}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm animate-fade-in rounded-2xl border border-repressurizer-border bg-repressurizer-surface p-5 shadow-[0_24px_64px_rgba(0,0,0,0.55)]">
        <h2 className="text-base font-semibold text-white tracking-tight">{t("tray.closeChoice.title")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-repressurizer-text-muted">
          {t("tray.closeChoice.desc")}
        </p>
        <div className="mt-5 space-y-2">
          <button
            type="button"
            onClick={onMinimize}
            className="btn-press flex w-full items-center justify-center rounded-xl bg-repressurizer-accent px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover"
          >
            {t("tray.closeChoice.minimize")}
          </button>
          <button
            type="button"
            onClick={onQuit}
            className="btn-press flex w-full items-center justify-center rounded-xl border border-repressurizer-border bg-repressurizer-bg px-4 py-2.5 text-sm font-medium text-repressurizer-text transition-colors hover:border-repressurizer-border hover:bg-repressurizer-surface-hover"
          >
            {t("tray.closeChoice.quit")}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="btn-press flex w-full items-center justify-center rounded-xl px-4 py-2 text-xs font-medium text-repressurizer-text-faint transition-colors hover:text-repressurizer-text"
          >
            {t("common.cancel")}
          </button>
        </div>
      </div>
    </DialogOverlay>
  );
}

function UpdateBanner({
  version,
  installing,
  onInstall,
  onDismiss,
}: {
  version: string;
  installing: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  return (
    <div className="border-t border-repressurizer-border bg-repressurizer-surface px-4 py-2">
      <div className="mx-auto flex max-w-5xl items-center gap-3">
        <CloudArrowDown size={16} weight="duotone" className="text-repressurizer-accent" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-repressurizer-text">
            {t("settings.updates.available", { version })}
          </p>
          <p className="text-[11px] text-repressurizer-text-faint">
            {t("settings.updates.banner.desc")}
          </p>
        </div>
        <button
          onClick={onInstall}
          disabled={installing}
          className="btn-press rounded-lg bg-repressurizer-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-repressurizer-accent-hover disabled:opacity-50"
        >
          {installing ? t("settings.updates.installing") : t("settings.updates.install", { version })}
        </button>
        <button
          onClick={onDismiss}
          className="btn-press flex h-7 w-7 items-center justify-center rounded-lg text-repressurizer-text-muted transition-colors hover:bg-repressurizer-surface-hover hover:text-white"
          aria-label={t("common.close")}
        >
          <X size={14} weight="bold" />
        </button>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
      <ToastContainer />
      <CommandPalette />
    </ErrorBoundary>
  );
}
