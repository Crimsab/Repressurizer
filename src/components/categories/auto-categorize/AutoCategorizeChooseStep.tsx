import { useCallback, useMemo, useState } from "react";
import {
  Buildings,
  Calendar,
  Clock,
  HardDrives,
  CopySimple,
  Desktop,
  Flag,
  Funnel,
  Globe,
  Playlist,
  Sparkle,
  Spinner,
  Star,
  Tag,
  TextAa,
  Timer,
  Trash,
  Warning,
  ArrowDown,
  ArrowRight,
  ArrowUp,
} from "@phosphor-icons/react";
import {
  isDetailsCacheCurrent,
  useGameStore,
} from "../../../stores/gameStore";
import { useSettingsStore } from "../../../stores/settingsStore";
import { useCategoryStore } from "../../../stores/categoryStore";
import { useSteamRatingsStore } from "../../../stores/steamRatingsStore";
import { useBackgroundFetchStore } from "../../../stores/backgroundFetchStore";
import { useHltbStore } from "../../../stores/hltbStore";
import { useFailedGamesStore } from "../../../stores/failedGamesStore";
import { HLTB_MAX_FAILS, useHltbIgnoredStore } from "../../../stores/hltbIgnoredStore";
import { isSteamDetailId, planDetailRefresh } from "../../../lib/detailsCache";
import { storeReleaseDateNeedsRefresh } from "../../../lib/releaseDates";
import { steamRatingIdsNeedingFetch } from "../../../lib/steamRatings";
import {
  BUILTIN_CATEGORIZER_TYPES,
  type AutoCategorizePreset,
  type BuiltInCategorizerType,
} from "../../../stores/autoCategorizeStore";
import { useT, type TranslationKey } from "../../../lib/i18n";
import {
  categorizerRequirement,
  isPresetEnabled,
  type CategorizerRequirement,
  type CategorizerType,
} from "./autoCategorizeModel";

const CATEGORIZERS: {
  value: CategorizerType;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  icon: typeof Clock;
}[] = [
  { value: "custom", labelKey: "auto.byCustom", descriptionKey: "auto.byCustom.desc", icon: Funnel },
  { value: "name", labelKey: "auto.byName", descriptionKey: "auto.byName.desc", icon: TextAa },
  { value: "genre", labelKey: "auto.byGenre", descriptionKey: "auto.byGenre.desc", icon: Tag },
  { value: "year", labelKey: "auto.byYear", descriptionKey: "auto.byYear.desc", icon: Calendar },
  { value: "rating", labelKey: "auto.byRating", descriptionKey: "auto.byRating.desc", icon: Star },
  { value: "score", labelKey: "auto.byScore", descriptionKey: "auto.byScore.desc", icon: Star },
  { value: "tags", labelKey: "auto.byTags", descriptionKey: "auto.byTags.desc", icon: Playlist },
  { value: "flags", labelKey: "auto.byFlags", descriptionKey: "auto.byFlags.desc", icon: Flag },
  { value: "hltb", labelKey: "auto.byHltb", descriptionKey: "auto.byHltb.desc", icon: Timer },
  { value: "disk", labelKey: "auto.byDisk", descriptionKey: "auto.byDisk.desc", icon: HardDrives },
  { value: "hours", labelKey: "auto.byPlaytime", descriptionKey: "auto.byPlaytime.desc", icon: Clock },
  { value: "platform", labelKey: "auto.byPlatform", descriptionKey: "auto.byPlatform.desc", icon: Desktop },
  { value: "devpub", labelKey: "auto.byDevPub", descriptionKey: "auto.byDevPub.desc", icon: Buildings },
  { value: "language", labelKey: "auto.byLanguage", descriptionKey: "auto.byLanguage.desc", icon: Globe },
];

const REQUIREMENT_LABELS: Record<CategorizerRequirement, TranslationKey> = {
  details: "auto.needsDetails",
  releaseDates: "auto.needsReleaseDates",
  ratings: "auto.needsRatings",
  hltb: "auto.needsHltb",
};

export function categorizerLabel(type: CategorizerType, t: ReturnType<typeof useT>): string {
  const option = CATEGORIZERS.find((item) => item.value === type);
  if (!option) return type;
  return t(option.labelKey);
}

export function ChooseStep({
  presets,
  selectedBuiltIns = [],
  diaryMode = false,
  onChoose,
  onRunPresets,
  onRunPresetsCachedOnly,
  onSmartSyncUncategorized,
  onTogglePreset,
  onToggleBuiltIn,
  onSelectAllBuiltIns,
  onClearBuiltIns,
  onLoadPreset,
  onDeletePreset,
  onMovePreset,
  error,
}: {
  presets: AutoCategorizePreset[];
  selectedBuiltIns?: BuiltInCategorizerType[];
  diaryMode?: boolean;
  onChoose: (t: CategorizerType) => void;
  onRunPresets: () => void;
  onRunPresetsCachedOnly: () => void;
  onSmartSyncUncategorized: () => void;
  onTogglePreset: (id: string) => void;
  onToggleBuiltIn: (type: BuiltInCategorizerType) => void;
  onSelectAllBuiltIns: () => void;
  onClearBuiltIns: () => void;
  onLoadPreset: (preset: AutoCategorizePreset) => void;
  onDeletePreset: (id: string) => void;
  onMovePreset: (id: string, direction: -1 | 1) => void;
  error: string;
}) {
  const t = useT();
  const gameCount = useGameStore((s) => Object.keys(s.games).length);
  const games = useGameStore((s) => s.games);
  const collections = useCategoryStore((s) => s.collections);
  const uncategorizedCount = useMemo(() => {
    const categorized = new Set(collections.flatMap((c) => c.added));
    return Object.keys(games).map(Number).filter((id) => !categorized.has(id)).length;
  }, [collections, games]);
  const details = useGameStore((s) => s.details);
  const detailsCacheMaxAgeDays = useSettingsStore((s) => s.detailsCacheMaxAgeDays);
  const ratings = useSteamRatingsStore((s) => s.ratings);
  const ratingsHydrated = useSteamRatingsStore((s) => s.hydrated);
  const ratingsHydrating = useSteamRatingsStore((s) => s.hydrating);
  const hydrateRatingsCache = useSteamRatingsStore((s) => s.hydrateCache);
  const hltbData = useHltbStore((s) => s.data);
  const ignoredDetailFails = useFailedGamesStore((s) => s.fails);
  const ignoredHltbFails = useHltbIgnoredStore((s) => s.fails);
  const currency = useSettingsStore((s) => s.currency);
  const storeCountryCode = useSettingsStore((s) => s.storeCountryCode);
  const [cacheNotice, setCacheNotice] = useState("");
  const gameIds = useMemo(() => Object.keys(games).map(Number), [games]);
  const selectedBuiltInSet = useMemo(
    () => new Set<BuiltInCategorizerType>(diaryMode ? [] : selectedBuiltIns),
    [diaryMode, selectedBuiltIns]
  );
  const enabledPresetCount = useMemo(
    () => presets.filter(isPresetEnabled).length,
    [presets]
  );
  const builtInCount = selectedBuiltInSet.size;
  const queuedCount = enabledPresetCount + builtInCount;
  const detailGameIds = useMemo(() => gameIds.filter(isSteamDetailId), [gameIds]);
  const ignoredHltbSet = useMemo(
    () =>
      new Set(
        Object.entries(ignoredHltbFails)
          .filter(([, count]) => count >= HLTB_MAX_FAILS)
          .map(([id]) => Number(id))
      ),
    [ignoredHltbFails]
  );
  const { detailIds: fetchableDetailIds, staleCount: staleDetailCount, priceOnlyIds, ignoredCount: ignoredDetailCount } = useMemo(
    () => planDetailRefresh(detailGameIds, details, {
      currency, storeCountryCode, detailsMaxAgeDays: detailsCacheMaxAgeDays, ignoredDetailFails,
    }),
    [currency, storeCountryCode, details, detailsCacheMaxAgeDays, detailGameIds, ignoredDetailFails],
  );
  const pendingDetailCount = fetchableDetailIds.length + ignoredDetailCount;
  const cachedCount = detailGameIds.length - pendingDetailCount;
  const missingHltbIds = useMemo(
    () => gameIds.filter((id) => !hltbData[id]),
    [gameIds, hltbData]
  );
  const fetchableHltbIds = useMemo(
    () => missingHltbIds.filter((id) => !ignoredHltbSet.has(id)),
    [ignoredHltbSet, missingHltbIds]
  );
  const hltbIgnoredCount = missingHltbIds.length - fetchableHltbIds.length;
  const hltbCount = gameCount - missingHltbIds.length;
  const storeReleaseDateIdsNeedingRefresh = useMemo(
    () => gameIds.filter((id) => isDetailsCacheCurrent(details[id]) && storeReleaseDateNeedsRefresh(details[id])),
    [details, gameIds]
  );
  const storeReleaseDateCount = gameIds.filter((id) =>
    isDetailsCacheCurrent(details[id]) && !storeReleaseDateNeedsRefresh(details[id])
  ).length;
  const storeReleaseDatesBlockedByDetails =
    gameCount - storeReleaseDateCount - storeReleaseDateIdsNeedingRefresh.length;
  const missingRatings = ratingsHydrated ? steamRatingIdsNeedingFetch(games, ratings) : [];
  const ratingCount = ratingsHydrated ? gameCount - missingRatings.length : 0;
  const detailsRunning = useBackgroundFetchStore((s) => s.detailsRunning);
  const detailsFetched = useBackgroundFetchStore((s) => s.detailsFetched);
  const detailsTotal = useBackgroundFetchStore((s) => s.detailsTotal);
  const startDetailsFetch = useBackgroundFetchStore((s) => s.startDetailsFetch);
  const hltbRunning = useBackgroundFetchStore((s) => s.hltbRunning);
  const hltbFetched = useBackgroundFetchStore((s) => s.hltbFetched);
  const hltbTotal = useBackgroundFetchStore((s) => s.hltbTotal);
  const ratingsRunning = useBackgroundFetchStore((s) => s.ratingsRunning);
  const ratingsFetched = useBackgroundFetchStore((s) => s.ratingsFetched);
  const ratingsTotal = useBackgroundFetchStore((s) => s.ratingsTotal);
  const startRatingsFetch = useBackgroundFetchStore((s) => s.startRatingsFetch);
  const releaseDatesRunning = useBackgroundFetchStore((s) => s.releaseDatesRunning);
  const releaseDatesFetched = useBackgroundFetchStore((s) => s.releaseDatesFetched);
  const releaseDatesTotal = useBackgroundFetchStore((s) => s.releaseDatesTotal);
  const startStoreReleaseDateFetch = useBackgroundFetchStore((s) => s.startStoreReleaseDateFetch);
  const startHltbFetch = useBackgroundFetchStore((s) => s.startHltbFetch);

  const fetchItemsForIds = useCallback((ids: number[]) => (
    ids.map((id) => ({ appId: id, name: games[id]?.name ?? `#${id}` }))
  ), [games]);

  const handleFetchDetails = () => {
    setCacheNotice("");
    if (fetchableDetailIds.length > 0) {
      startDetailsFetch(fetchableDetailIds);
      return;
    }
    if (pendingDetailCount > 0) {
      setCacheNotice(t("auto.cache.onlyIgnored"));
      return;
    }
    setCacheNotice(t("auto.cache.ready"));
  };

  const handleFetchRatings = async (): Promise<boolean> => {
    if (!ratingsHydrated) await hydrateRatingsCache();
    const currentRatings = useSteamRatingsStore.getState().ratings;
    const missing = steamRatingIdsNeedingFetch(games, currentRatings);
    if (missing.length > 0) {
      startRatingsFetch(fetchItemsForIds(missing));
      return true;
    }
    return false;
  };

  const handleFetchHltb = () => {
    setCacheNotice("");
    if (fetchableHltbIds.length > 0) {
      startHltbFetch(fetchItemsForIds(fetchableHltbIds));
      return;
    }
    if (missingHltbIds.length > 0) {
      setCacheNotice(t("auto.cache.hltbOnlyIgnored"));
      return;
    }
    setCacheNotice(t("auto.cache.ready"));
  };

  const handleFetchStoreReleaseDates = () => {
    setCacheNotice("");
    if (storeReleaseDateIdsNeedingRefresh.length > 0) {
      startStoreReleaseDateFetch(fetchItemsForIds(storeReleaseDateIdsNeedingRefresh));
      return;
    }
    setCacheNotice(t("auto.cache.ready"));
  };

  return (
    <div className="space-y-2">
      <div className="autocat-cache-grid mb-3 grid gap-2">
        <CacheStatusCard
          label={t("auto.cache.details")}
          cached={cachedCount}
          total={detailGameIds.length}
          running={detailsRunning}
          progress={detailsFetched}
          progressTotal={detailsTotal}
          missing={pendingDetailCount}
          fetchable={fetchableDetailIds.length}
          notes={[
            staleDetailCount > 0 ? t("auto.cache.detailsStale", { count: staleDetailCount }) : "",
            priceOnlyIds.length > 0 ? t("auto.cache.wrongCurrency", { count: priceOnlyIds.length }) : "",
            ignoredDetailCount > 0 ? t("auto.cache.ignored", { count: ignoredDetailCount }) : "",
          ].filter(Boolean)}
          onFetch={handleFetchDetails}
        />
        <CacheStatusCard
          label={t("auto.cache.releaseDates")}
          cached={storeReleaseDateCount}
          total={gameCount}
          running={releaseDatesRunning}
          progress={releaseDatesFetched}
          progressTotal={releaseDatesTotal}
          missing={gameCount - storeReleaseDateCount}
          fetchable={storeReleaseDateIdsNeedingRefresh.length}
          notes={[
            storeReleaseDateIdsNeedingRefresh.length > 0 ? t("auto.cache.releaseDatesMissing", { count: storeReleaseDateIdsNeedingRefresh.length }) : "",
            storeReleaseDatesBlockedByDetails > 0 ? t("auto.cache.releaseDatesNeedDetails", { count: storeReleaseDatesBlockedByDetails }) : "",
          ].filter(Boolean)}
          onFetch={handleFetchStoreReleaseDates}
        />
        <CacheStatusCard
          label={t("auto.cache.ratings")}
          cached={ratingCount}
          total={gameCount}
          running={ratingsRunning}
          progress={ratingsFetched}
          progressTotal={ratingsTotal}
          missing={ratingsHydrated ? missingRatings.length : gameCount}
          fetchable={ratingsHydrated ? missingRatings.length : gameCount}
          loading={ratingsHydrating || !ratingsHydrated}
          onFetch={handleFetchRatings}
        />
        <CacheStatusCard
          label={t("auto.cache.hltb")}
          cached={hltbCount}
          total={gameCount}
          running={hltbRunning}
          progress={hltbFetched}
          progressTotal={hltbTotal}
          missing={missingHltbIds.length}
          fetchable={fetchableHltbIds.length}
          notes={[
            hltbIgnoredCount > 0 ? t("auto.cache.hltbIgnored", { count: hltbIgnoredCount }) : "",
          ].filter(Boolean)}
          onFetch={handleFetchHltb}
        />
      </div>

      {cacheNotice && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-repressurizer-border-subtle bg-repressurizer-surface px-3 py-2 text-xs text-repressurizer-text-muted">
          <Warning size={14} weight="duotone" className="shrink-0 text-repressurizer-text-faint" />
          {cacheNotice}
        </div>
      )}

      {error && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-repressurizer-danger/20 bg-repressurizer-danger/8 p-3 text-sm text-repressurizer-danger">
          <Warning size={16} weight="fill" />
          {error}
        </div>
      )}

      <div
        data-testid="autocat-batch-panel"
        className="mb-4 rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg p-3"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-2">
            <h3 className="text-xs font-medium text-repressurizer-text-muted">
              {t("auto.presets.saved")}
            </h3>
            {builtInCount > 0 && (
              <span className="text-xs text-repressurizer-text-faint tabular-nums">
                {enabledPresetCount > 0
                  ? t("auto.batch.summary", { saved: enabledPresetCount, builtIn: builtInCount })
                  : t("auto.batch.builtInCount", { count: builtInCount })}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!diaryMode && (
              <button
                type="button"
                onClick={onSmartSyncUncategorized}
                disabled={queuedCount === 0 || uncategorizedCount === 0}
                className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-accent/35 bg-repressurizer-accent/10 px-2.5 py-1 text-[11px] font-medium text-repressurizer-accent transition-colors hover:bg-repressurizer-accent/20 disabled:opacity-40"
              >
                <Sparkle size={12} weight="duotone" />
                {t("auto.presets.smartSync")}
                <span className="font-mono text-[10px] tabular-nums text-repressurizer-accent/80">
                  {uncategorizedCount}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={onRunPresetsCachedOnly}
              disabled={queuedCount === 0}
              className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-2.5 py-1 text-[11px] font-medium text-repressurizer-text-muted transition-colors hover:border-repressurizer-accent hover:text-repressurizer-accent disabled:opacity-40"
            >
              <CopySimple size={12} weight="duotone" />
              {t("auto.presets.runCached")}
            </button>
            <button
              type="button"
              onClick={onRunPresets}
              disabled={queuedCount === 0}
              className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-repressurizer-accent/15 px-2.5 py-1 text-[11px] font-medium text-repressurizer-accent transition-colors hover:bg-repressurizer-accent/25 disabled:opacity-40"
            >
              <Playlist size={12} weight="duotone" />
              {t("auto.presets.runAll")}
              {queuedCount > 0 && (
                <span className="font-mono text-[10px] tabular-nums text-repressurizer-accent/70">
                  {queuedCount}
                </span>
              )}
            </button>
          </div>
        </div>
        {presets.length > 0 ? (
          <div className="space-y-1">
            {presets.map((preset, index) => {
              const enabled = isPresetEnabled(preset);
              const toggleId = `autocat-preset-toggle-${preset.id}`;
              return (
                <div
                  key={preset.id}
                  data-testid={`autocat-preset-${preset.id}`}
                  className="flex items-center gap-2 rounded-lg border border-repressurizer-border-subtle bg-repressurizer-surface px-2 py-2"
                >
                  <label
                    htmlFor={toggleId}
                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-repressurizer-surface-hover"
                  >
                    <input
                      id={toggleId}
                      data-testid={`autocat-preset-check-${preset.id}`}
                      type="checkbox"
                      checked={enabled}
                      onChange={() => onTogglePreset(preset.id)}
                      aria-label={t("auto.batch.toggleRule", { name: preset.name })}
                      className="focus-ring h-4 w-4 rounded border-repressurizer-border accent-repressurizer-accent"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => onLoadPreset(preset)}
                    className={`min-w-0 flex-1 text-left transition-opacity ${enabled ? "" : "opacity-60"}`}
                  >
                    <span className="block truncate text-sm font-medium text-repressurizer-text">
                      {preset.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-repressurizer-text-faint">
                      {categorizerLabel(preset.type, t)} · {preset.target === "diary" ? t("auto.destination.diary") : t("auto.destination.collections")}
                      {preset.target === "diary" && preset.diaryColumn ? ` · ${preset.diaryColumn}` : ""}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onMovePreset(preset.id, -1)}
                    disabled={index === 0}
                    className="btn-press flex h-7 w-7 items-center justify-center rounded-lg text-repressurizer-text-faint hover:bg-repressurizer-surface-hover hover:text-repressurizer-text disabled:opacity-30"
                    title={t("auto.moveUp")}
                    aria-label={t("auto.moveUp")}
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMovePreset(preset.id, 1)}
                    disabled={index === presets.length - 1}
                    className="btn-press flex h-7 w-7 items-center justify-center rounded-lg text-repressurizer-text-faint hover:bg-repressurizer-surface-hover hover:text-repressurizer-text disabled:opacity-30"
                    title={t("auto.moveDown")}
                    aria-label={t("auto.moveDown")}
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeletePreset(preset.id)}
                    className="btn-press flex h-7 w-7 items-center justify-center rounded-lg text-repressurizer-danger/70 hover:bg-repressurizer-danger/10 hover:text-repressurizer-danger"
                    title={t("auto.delete")}
                    aria-label={t("auto.delete")}
                  >
                    <Trash size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-repressurizer-border-subtle bg-repressurizer-surface px-3 py-2.5">
            <p className="text-xs text-repressurizer-text-muted">
              {diaryMode ? t("auto.presets.emptyDiary") : t("auto.presets.empty")}
            </p>
            {!diaryMode && builtInCount === 0 && (
              <button
                type="button"
                data-testid="autocat-select-all-empty"
                onClick={onSelectAllBuiltIns}
                className="btn-press shrink-0 rounded-lg border border-repressurizer-border bg-repressurizer-bg px-2.5 py-1 text-xs font-medium text-repressurizer-text-muted transition-colors hover:border-repressurizer-accent hover:text-repressurizer-accent"
              >
                {t("auto.batch.selectAllBuiltIn")}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-repressurizer-text-muted">
          {diaryMode ? t("auto.diary.chooseSourceDesc") : t("auto.choose.desc")}
        </p>
        {!diaryMode && (
          <div className="flex items-center gap-2">
            {builtInCount < BUILTIN_CATEGORIZER_TYPES.length && (
              <button
                type="button"
                data-testid="autocat-select-all-builtins"
                onClick={onSelectAllBuiltIns}
                className="btn-press rounded-lg border border-repressurizer-border bg-repressurizer-bg px-2.5 py-1 text-xs font-medium text-repressurizer-text-muted transition-colors hover:border-repressurizer-accent hover:text-repressurizer-accent"
              >
                {t("auto.batch.selectAll")}
              </button>
            )}
            {builtInCount > 0 && (
              <button
                type="button"
                data-testid="autocat-clear-builtins"
                onClick={onClearBuiltIns}
                className="btn-press rounded-lg border border-repressurizer-border bg-repressurizer-bg px-2.5 py-1 text-xs font-medium text-repressurizer-text-muted transition-colors hover:text-white hover:bg-repressurizer-surface-hover"
              >
                {t("auto.batch.clearSelection")}
              </button>
            )}
          </div>
        )}
      </div>
      {CATEGORIZERS.map((c) => {
        const Icon = c.icon;
        const label = t(c.labelKey);
        const description = t(c.descriptionKey);
        const requirement = categorizerRequirement(c.value);
        if (diaryMode || c.value === "custom") {
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => onChoose(c.value)}
              className="btn-press group flex w-full items-center gap-3 rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg px-3.5 py-2.5 text-left transition-[border-color,background-color,box-shadow] hover:border-repressurizer-accent/55 hover:bg-repressurizer-accent/[0.05] hover:shadow-pop-sm"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-repressurizer-accent/20 bg-repressurizer-accent/10 text-repressurizer-accent transition-colors group-hover:border-repressurizer-accent/40">
                <Icon size={17} weight="duotone" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white">{label}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-repressurizer-text-faint">{description}</p>
              </div>
              {requirement && (
                <span className="shrink-0 rounded-md border border-repressurizer-border-subtle bg-repressurizer-surface px-2 py-0.5 text-[10px] font-medium text-repressurizer-text-muted">
                  {t(REQUIREMENT_LABELS[requirement])}
                </span>
              )}
              <ArrowRight size={16} className="shrink-0 text-repressurizer-text-faint transition-colors group-hover:text-repressurizer-accent" />
            </button>
          );
        }
        const builtInType = c.value;
        const isSelected = selectedBuiltInSet.has(builtInType);
        const checkboxId = `autocat-builtin-toggle-${builtInType}`;
        return (
          <div
            key={builtInType}
            className={`flex w-full items-center rounded-xl border transition-[border-color,background-color,box-shadow] hover:border-repressurizer-accent/55 hover:bg-repressurizer-accent/[0.05] hover:shadow-pop-sm ${
              isSelected
                ? "border-repressurizer-accent/45 bg-repressurizer-accent/[0.04]"
                : "border-repressurizer-border-subtle bg-repressurizer-bg"
            }`}
          >
            <label
              htmlFor={checkboxId}
              className="flex min-h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center pl-2.5"
            >
              <input
                id={checkboxId}
                data-testid={`autocat-builtin-check-${builtInType}`}
                type="checkbox"
                checked={isSelected}
                onChange={() => onToggleBuiltIn(builtInType)}
                aria-label={t("auto.batch.toggleRule", { name: label })}
                className="focus-ring h-4 w-4 rounded border-repressurizer-border accent-repressurizer-accent"
              />
            </label>
            <button
              type="button"
              onClick={() => onChoose(builtInType)}
              className="btn-press group flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2.5 pr-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-repressurizer-accent"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-repressurizer-accent/20 bg-repressurizer-accent/10 text-repressurizer-accent transition-colors group-hover:border-repressurizer-accent/40">
                <Icon size={17} weight="duotone" />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white">{label}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-repressurizer-text-faint">{description}</p>
              </div>
              {requirement && (
                <span className="shrink-0 rounded-md border border-repressurizer-border-subtle bg-repressurizer-surface px-2 py-0.5 text-[10px] font-medium text-repressurizer-text-muted">
                  {t(REQUIREMENT_LABELS[requirement])}
                </span>
              )}
              <ArrowRight size={16} className="shrink-0 text-repressurizer-text-faint transition-colors group-hover:text-repressurizer-accent" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function CacheStatusCard({
  label,
  cached,
  total,
  running,
  progress,
  progressTotal,
  missing,
  fetchable,
  notes,
  loading,
  onFetch,
}: {
  label: string;
  cached: number;
  total: number;
  running: boolean;
  progress: number;
  progressTotal: number;
  missing: number;
  fetchable?: number;
  notes?: string[];
  loading?: boolean;
  onFetch?: () => void;
}) {
  const t = useT();
  const isComplete = total > 0 && missing === 0;
  const fetchableCount = fetchable ?? missing;
  return (
    <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-[11px] font-medium leading-tight text-repressurizer-text-faint">
          {label}
        </p>
        {loading ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-400">
            <Spinner size={9} className="animate-spin" />
            {t("auto.loadingCache")}
          </span>
        ) : running ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-400">
            <Spinner size={9} className="animate-spin" />
            {progress}/{progressTotal}
          </span>
        ) : isComplete ? (
          <span className="shrink-0 rounded-md bg-repressurizer-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-repressurizer-accent">
            {t("auto.allCached")}
          </span>
        ) : onFetch && fetchableCount > 0 ? (
          <button
            type="button"
            onClick={onFetch}
            className="btn-press shrink-0 rounded-md bg-repressurizer-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-repressurizer-accent transition-colors hover:bg-repressurizer-accent/25"
          >
            {t("auto.fetchNow")}
          </button>
        ) : null}
      </div>
      <p className="mt-1 font-mono text-sm font-medium tabular-nums text-repressurizer-text">
        {cached} / {total}
      </p>
      {notes && notes.length > 0 && (
        <div className="mt-1 space-y-0.5">
          {notes.map((note) => (
            <p key={note} className="text-[10px] leading-snug text-repressurizer-text-faint">
              {note}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
