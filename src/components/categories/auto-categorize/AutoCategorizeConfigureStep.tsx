import {
  ArrowLeft,
  ArrowRight,
  CopySimple,
  FloppyDisk,
  Plus,
} from "@phosphor-icons/react";
import type { CustomAutoCatConfigV1 } from "../../../lib/customAutoCategorize";
import type {
  DevPubConfig,
  FlagsConfig,
  GenreConfig,
  HoursConfig,
  LanguageConfig,
  NameConfig,
  PlatformConfig,
  SteamRatingConfig,
  TagsConfig,
  ScoreConfig,
  YearConfig,
} from "../../../lib/tauri";
import type { SteamCollection } from "../../../lib/types";
import { useT } from "../../../lib/i18n";
import { diskConfigError, type DiskConfig } from "../../../lib/diskCategorizer";
import { DiskConfigForm, type useDiskScan } from "./DiskConfigForm";
import { CustomRuleBuilder } from "./CustomRuleBuilder";
import { RuleInspectorPanel } from "./RuleInspectorPanel";
import type {
  AutoCatMetadata,
  CategorizerType,
} from "./autoCategorizeModel";
import {
  DevPubConfigForm,
  FlagsConfigForm,
  GenreConfigForm,
  HoursConfigForm,
  LanguageConfigForm,
  NameConfigForm,
  PlatformConfigForm,
  PrefixInput,
  TagsConfigForm,
  YearConfigForm,
} from "./AutoCategorizeBasicForms";
import { SteamRatingConfigForm } from "./SteamRatingConfigForm";
import { StepLayout } from "./AutoCategorizeStepLayout";

export function ConfigureStep({
  type, diskConfig, setDiskConfig, diskScan, hoursConfig, setHoursConfig, genreConfig, setGenreConfig,
  tagsConfig, setTagsConfig, yearConfig, setYearConfig, scoreConfig, setScoreConfig,
  devPubConfig, setDevPubConfig, flagsConfig, setFlagsConfig,
  languageConfig, setLanguageConfig,
  platformConfig, setPlatformConfig, nameConfig, setNameConfig,
  ratingConfig, setRatingConfig,
  hltbConfig, setHltbConfig, customConfig, setCustomConfig, collections, metadata, diaryMode = false, presetName, setPresetName, onSavePreset, onNewRule,
  loadedPresetId, error, onBack, onNext, onCachedOnly, cachedOnlyAvailable, cachedOnlyMissingCount,
}: {
  type: CategorizerType;
  diskConfig: DiskConfig; setDiskConfig: (c: DiskConfig) => void;
  diskScan: ReturnType<typeof useDiskScan>;
  hoursConfig: HoursConfig; setHoursConfig: (c: HoursConfig) => void;
  genreConfig: GenreConfig; setGenreConfig: (c: GenreConfig) => void;
  tagsConfig: TagsConfig; setTagsConfig: (c: TagsConfig) => void;
  yearConfig: YearConfig; setYearConfig: (c: YearConfig) => void;
  scoreConfig: ScoreConfig; setScoreConfig: (c: ScoreConfig) => void;
  devPubConfig: DevPubConfig; setDevPubConfig: (c: DevPubConfig) => void;
  flagsConfig: FlagsConfig; setFlagsConfig: (c: FlagsConfig) => void;
  languageConfig: LanguageConfig; setLanguageConfig: (c: LanguageConfig) => void;
  platformConfig: PlatformConfig; setPlatformConfig: (c: PlatformConfig) => void;
  nameConfig: NameConfig; setNameConfig: (c: NameConfig) => void;
  ratingConfig: SteamRatingConfig; setRatingConfig: (c: SteamRatingConfig) => void;
  hltbConfig: HoursConfig; setHltbConfig: (c: HoursConfig) => void;
  customConfig: CustomAutoCatConfigV1; setCustomConfig: (c: CustomAutoCatConfigV1) => void;
  collections: SteamCollection[];
  metadata: AutoCatMetadata;
  diaryMode?: boolean;
  presetName: string;
  setPresetName: (name: string) => void;
  onSavePreset: () => void;
  onNewRule: () => void;
  loadedPresetId: string | null;
  error: string;
  onBack: () => void;
  onNext: () => void;
  onCachedOnly: () => void;
  cachedOnlyAvailable: boolean;
  cachedOnlyMissingCount: number;
}) {
  const t = useT();
  const diskBlocked = type === "disk" && (!diskScan.inventory || !!diskConfigError(diskConfig, diskScan.inventory));
  return (
    <StepLayout error={error} footer={(
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={onBack} className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-border px-4 py-2 text-sm text-repressurizer-text-muted transition-colors hover:text-white hover:bg-repressurizer-surface-hover">
          <ArrowLeft size={14} />
          {t("auto.back")}
        </button>
        <div className="ml-auto flex items-center gap-2">
          {cachedOnlyAvailable && (
            <button
              onClick={onCachedOnly}
              className="btn-press inline-flex items-center gap-1.5 rounded-xl border border-repressurizer-border bg-repressurizer-surface px-4 py-2 text-sm font-medium text-repressurizer-text-muted transition-colors hover:border-repressurizer-accent hover:text-repressurizer-accent"
              title={t("auto.cachedOnlyTooltip", { count: cachedOnlyMissingCount })}
            >
              <CopySimple size={14} />
              {t("auto.runCachedOnly")}
            </button>
          )}
          <button disabled={diskBlocked} onClick={onNext} className="btn-press disabled:opacity-50 inline-flex items-center gap-1.5 rounded-xl bg-repressurizer-accent px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover">
            {t("auto.run")}
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    )}>
    <div className="space-y-5">
      <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg px-4 py-3">
        <div className="mb-1.5 flex items-center justify-between gap-3">
          <label className="block text-[11px] uppercase tracking-wider text-repressurizer-text-faint font-medium">
            {loadedPresetId ? t("auto.preset.editing") : t("auto.preset.new")}
          </label>
          {type === "custom" && (
            <button
              type="button"
              onClick={onNewRule}
              className="btn-press inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-repressurizer-text-muted transition-colors hover:bg-repressurizer-surface-hover hover:text-repressurizer-accent"
            >
              <Plus size={13} weight="bold" />
              {t("auto.newRule")}
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={t("auto.presetName")}
            className="min-w-0 flex-1 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-3 py-2 text-sm text-repressurizer-text placeholder:text-repressurizer-text-faint focus:border-repressurizer-accent focus:outline-none"
          />
          <button
            type="button"
            disabled={diskBlocked}
            onClick={onSavePreset}
            className="btn-press inline-flex items-center gap-1.5 rounded-lg bg-repressurizer-accent/15 px-3 py-2 text-sm font-medium text-repressurizer-accent transition-colors hover:bg-repressurizer-accent/25"
          >
            <FloppyDisk size={14} weight="duotone" />
            {loadedPresetId ? t("auto.update") : t("auto.save")}
          </button>
        </div>
      </div>

      {type === "disk" && <DiskConfigForm config={diskConfig} onChange={setDiskConfig} scan={diskScan} />}
      {type === "hours" && <HoursConfigForm config={hoursConfig} onChange={setHoursConfig} />}
      {type === "genre" && <GenreConfigForm config={genreConfig} onChange={setGenreConfig} suggestions={metadata.genreValues} />}
      {type === "tags" && <TagsConfigForm config={tagsConfig} onChange={setTagsConfig} suggestions={metadata.tagValues} metadata={metadata} />}
      {type === "year" && <YearConfigForm config={yearConfig} onChange={setYearConfig} />}
      {type === "hltb" && <HoursConfigForm config={hltbConfig} onChange={setHltbConfig} label={t("auto.hltbBuckets")} showHltbMode showHltbUnknown />}
      {type === "devpub" && <DevPubConfigForm config={devPubConfig} onChange={setDevPubConfig} suggestions={metadata.studioValues} metadata={metadata} />}
      {type === "flags" && <FlagsConfigForm config={flagsConfig} onChange={setFlagsConfig} suggestions={metadata.flagValues} metadata={metadata} />}
      {type === "language" && <LanguageConfigForm config={languageConfig} onChange={setLanguageConfig} suggestions={metadata.languageValues} metadata={metadata} />}
      {type === "platform" && <PlatformConfigForm config={platformConfig} onChange={setPlatformConfig} />}
      {type === "name" && <NameConfigForm config={nameConfig} onChange={setNameConfig} />}
      {type === "rating" && <SteamRatingConfigForm config={ratingConfig} onChange={setRatingConfig} />}
      {type === "custom" && (
        <div className="space-y-4">
          <CustomRuleBuilder config={customConfig} onChange={setCustomConfig} collections={collections} diaryMode={diaryMode} />
          <RuleInspectorPanel config={customConfig} collections={collections} />
        </div>
      )}
      {type === "score" && (
        <div className="space-y-4">
        <PrefixInput value={scoreConfig.prefix ?? ""} onChange={(prefix) => setScoreConfig({ ...scoreConfig, prefix })} />
        <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg p-4 text-sm text-repressurizer-text-muted">
          <p className="font-medium text-repressurizer-text mb-2">{t("auto.metacriticBuckets")}</p>
          <div className="space-y-1.5 text-xs">
            {[
              { name: "Must-Play", range: "90-100" },
              { name: "Great", range: "75-89" },
              { name: "Good", range: "60-74" },
              { name: "Mixed", range: "40-59" },
              { name: "Poor", range: "0-39" },
            ].map((r) => (
              <div key={r.name} className="flex justify-between gap-3">
                <span className="min-w-0 break-words text-repressurizer-text">{scoreConfig.prefix}{r.name}</span>
                <span className="font-mono text-repressurizer-accent">{r.range}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-repressurizer-text-faint">{t("auto.metacriticSkipped")}</p>
        </div>
        </div>
      )}
    </div>
    </StepLayout>
  );
}

// ---- Sub-forms ----
