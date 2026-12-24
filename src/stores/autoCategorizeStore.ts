import { DEFAULT_DISK_CONFIG, type DiskConfig } from "../lib/diskCategorizer";
import { create } from "zustand";
import {
  cloneDefaultCustomConfig,
  normalizeCustomAutoCatConfig,
  type CustomAutoCatConfigV1,
} from "../lib/customAutoCategorize";
import type {
  HoursConfig,
  GenreConfig,
  TagsConfig,
  ScoreConfig,
  YearConfig,
  DevPubConfig,
  FlagsConfig,
  LanguageConfig,
  PlatformConfig,
  NameConfig,
  SteamRatingConfig,
  CategorizeResult,
} from "../lib/tauri";
import { defaultSteamRatingRules } from "../lib/steamRatings";

export type CategorizerType =
  | "disk"
  | "hours"
  | "genre"
  | "tags"
  | "year"
  | "score"
  | "rating"
  | "hltb"
  | "devpub"
  | "flags"
  | "language"
  | "platform"
  | "name"
  | "custom";
export type BuiltInCategorizerType = Exclude<CategorizerType, "custom">;
export const BUILTIN_CATEGORIZER_TYPES: readonly BuiltInCategorizerType[] = [
  "name",
  "genre",
  "year",
  "rating",
  "score",
  "tags",
  "flags",
  "hltb",
  "disk",
  "hours",
  "platform",
  "devpub",
  "language",
];
export type PersistStep = "choose" | "configure" | "preview" | "done";
export type PersistPreviewKind = "single" | "batch";
export type AutoCategorizePresetTarget = "collections" | "diary";
export type AutoCategorizeDiaryAction = "existingColumn" | "newColumn" | "autoColumns";
export const AUTO_CATEGORIZE_RESULT_SCOPE_VERSION = 3;

export type AutoCategorizePresetConfig =
  | DiskConfig
  | HoursConfig
  | GenreConfig
  | TagsConfig
  | YearConfig
  | ScoreConfig
  | DevPubConfig
  | FlagsConfig
  | LanguageConfig
  | PlatformConfig
  | NameConfig
  | SteamRatingConfig
  | CustomAutoCatConfigV1
  | Record<string, never>;

export interface AutoCategorizePreset {
  id: string;
  name: string;
  type: CategorizerType;
  config: AutoCategorizePresetConfig;
  createdAt: number;
  updatedAt: number;
  /** Destination used when this rule was saved; old presets default to collections. */
  target?: AutoCategorizePresetTarget;
  /** Diary status/custom-column key used by Diary AutoCat presets. */
  diaryColumn?: string;
  /** Diary AutoCat action; old presets default to the selected existing column. */
  diaryAction?: AutoCategorizeDiaryAction;
  /** Name/color used when a Diary AutoCat preset creates a new column. */
  diaryNewColumnName?: string;
  diaryNewColumnColor?: string;
  /** Settings for automatic one-column-per-result-group Diary runs. */
  diaryAutoColumnPrefix?: string;
  diaryAutoColumnLimit?: number;
  diaryAutoColumnReuse?: boolean;
  diaryMoveMatches?: boolean;
  /** Whether this saved preset is included in batch runs; omitted means enabled. */
  enabled?: boolean;
  communityPack?: { packId: string; version: string; author: string; ruleId: string; sourceChecksum: string; linked: boolean };
}

interface AutoCategorizeState {
  resultScopeVersion: number;
  lastType: CategorizerType;
  lastStep: PersistStep;
  lastPreviewKind: PersistPreviewKind;
  diskConfig: DiskConfig;
  hoursConfig: HoursConfig;
  genreConfig: GenreConfig;
  tagsConfig: TagsConfig;
  yearConfig: YearConfig;
  scoreConfig: ScoreConfig;
  devPubConfig: DevPubConfig;
  flagsConfig: FlagsConfig;
  languageConfig: LanguageConfig;
  platformConfig: PlatformConfig;
  nameConfig: NameConfig;
  ratingConfig: SteamRatingConfig;
  customConfig: CustomAutoCatConfigV1;
  presets: AutoCategorizePreset[];
  selectedBuiltIns: BuiltInCategorizerType[];
  lastResult: CategorizeResult | null;
  set: (patch: Partial<Omit<AutoCategorizeState, "set">>) => void;
}

export const DEFAULT_HOURS_CONFIG: HoursConfig = {
  prefix: "",
  rules: [
    { name: "Unplayed", min_hours: 0, max_hours: 0.01 },
    { name: "< 1h", min_hours: 0.01, max_hours: 1 },
    { name: "1-10h", min_hours: 1, max_hours: 10 },
    { name: "10-50h", min_hours: 10, max_hours: 50 },
    { name: "50-100h", min_hours: 50, max_hours: 100 },
    { name: "100h+", min_hours: 100, max_hours: 0 },
  ],
};

export const DEFAULT_GENRE_CONFIG: GenreConfig = {
  prefix: "",
  max_categories: undefined,
  ignored_genres: ["Free to Play"],
};

export const DEFAULT_TAGS_CONFIG: TagsConfig = {
  prefix: "",
  max_tags: 3,
  included_tags: [],
};

export const DEFAULT_YEAR_CONFIG: YearConfig = {
  prefix: "",
  grouping: "None",
  include_unknown: false,
  unknown_text: "Unknown Year",
};

export const DEFAULT_SCORE_CONFIG: ScoreConfig = {
  prefix: "",
};

export const DEFAULT_DEVPUB_CONFIG: DevPubConfig = {
  prefix: "(Studio) ",
  include_developers: true,
  include_publishers: true,
  selected: [],
  min_games: undefined,
};

export const DEFAULT_FLAGS_CONFIG: FlagsConfig = {
  prefix: "(Flag) ",
  max_flags: undefined,
  included_flags: [],
};

export const DEFAULT_LANGUAGE_CONFIG: LanguageConfig = {
  prefix: "(Language) ",
  max_languages: undefined,
  included_languages: [],
};

export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  prefix: "(Platform) ",
  include_windows: true,
  include_mac: true,
  include_linux: true,
};

export const DEFAULT_NAME_CONFIG: NameConfig = {
  prefix: "(Name) ",
  skip_leading_the: true,
  group_numbers: true,
  group_other: true,
};

export const DEFAULT_STEAM_RATING_CONFIG: SteamRatingConfig = {
  prefix: "",
  use_wilson_score: false,
  rules: defaultSteamRatingRules(),
};

const defaults: Omit<AutoCategorizeState, "set"> = {
  resultScopeVersion: AUTO_CATEGORIZE_RESULT_SCOPE_VERSION,
  lastType: "hours",
  lastStep: "choose",
  lastPreviewKind: "single",
  diskConfig: DEFAULT_DISK_CONFIG,
  hoursConfig: DEFAULT_HOURS_CONFIG,
  genreConfig: DEFAULT_GENRE_CONFIG,
  tagsConfig: DEFAULT_TAGS_CONFIG,
  yearConfig: DEFAULT_YEAR_CONFIG,
  scoreConfig: DEFAULT_SCORE_CONFIG,
  devPubConfig: DEFAULT_DEVPUB_CONFIG,
  flagsConfig: DEFAULT_FLAGS_CONFIG,
  languageConfig: DEFAULT_LANGUAGE_CONFIG,
  platformConfig: DEFAULT_PLATFORM_CONFIG,
  nameConfig: DEFAULT_NAME_CONFIG,
  ratingConfig: DEFAULT_STEAM_RATING_CONFIG,
  customConfig: cloneDefaultCustomConfig(),
  presets: [],
  selectedBuiltIns: [],
  lastResult: null,
};

function load(): Omit<AutoCategorizeState, "set"> {
  try {
    const raw = localStorage.getItem("repressurizer-autocategorize");
    if (raw) return normalizeLoadedState(JSON.parse(raw));
  } catch {}
  return defaults;
}

export function normalizeLoadedState(
  raw: Partial<Omit<AutoCategorizeState, "set">>
): Omit<AutoCategorizeState, "set"> {
  const lastType = isCategorizerType(raw.lastType) ? raw.lastType : defaults.lastType;
  const discardLegacyResult =
    raw.lastResult != null &&
    raw.resultScopeVersion !== AUTO_CATEGORIZE_RESULT_SCOPE_VERSION;
  return {
    ...defaults,
    ...raw,
    resultScopeVersion: AUTO_CATEGORIZE_RESULT_SCOPE_VERSION,
    lastType,
    lastStep: discardLegacyResult ? "choose" : (raw.lastStep ?? defaults.lastStep),
    lastPreviewKind: discardLegacyResult ? "single" : (raw.lastPreviewKind === "batch" ? "batch" : "single"),
    lastResult: discardLegacyResult ? null : (raw.lastResult ?? null),
    customConfig: normalizeCustomAutoCatConfig(raw.customConfig),
    presets: Array.isArray(raw.presets)
      ? raw.presets.map(normalizePreset).filter((preset): preset is AutoCategorizePreset => !!preset)
      : [],
    selectedBuiltIns: normalizeSelectedBuiltIns(raw.selectedBuiltIns),
  };
}

function normalizeSelectedBuiltIns(raw: unknown): BuiltInCategorizerType[] {
  if (!Array.isArray(raw)) return [];
  const selected = new Set(raw.filter(isBuiltInCategorizerType));
  return BUILTIN_CATEGORIZER_TYPES.filter((item) => selected.has(item));
}

function normalizePreset(raw: unknown): AutoCategorizePreset | null {
  if (!raw || typeof raw !== "object") return null;
  const preset = raw as Partial<AutoCategorizePreset>;
  if (!isCategorizerType(preset.type)) return null;
  const target = preset.target === "diary" || preset.target === "collections" ? preset.target : undefined;
  return {
    id: String(preset.id || `preset-${Date.now()}`),
    name: String(preset.name || preset.type),
    type: preset.type,
    config: preset.type === "custom" ? normalizeCustomAutoCatConfig(preset.config) : (preset.config ?? {}),
    createdAt: Number(preset.createdAt || Date.now()),
    updatedAt: Number(preset.updatedAt || Date.now()),
    target,
    diaryColumn: typeof preset.diaryColumn === "string" && preset.diaryColumn ? preset.diaryColumn : undefined,
    diaryAction: preset.diaryAction === "newColumn" || preset.diaryAction === "existingColumn" || preset.diaryAction === "autoColumns" ? preset.diaryAction : undefined,
    diaryNewColumnName: typeof preset.diaryNewColumnName === "string" && preset.diaryNewColumnName ? preset.diaryNewColumnName.slice(0, 24) : undefined,
    diaryNewColumnColor: typeof preset.diaryNewColumnColor === "string" && /^#[0-9a-fA-F]{6}$/.test(preset.diaryNewColumnColor) ? preset.diaryNewColumnColor.toLowerCase() : undefined,
    diaryAutoColumnPrefix: typeof preset.diaryAutoColumnPrefix === "string" ? preset.diaryAutoColumnPrefix.slice(0, 16) : undefined,
    diaryAutoColumnLimit: Number.isFinite(Number(preset.diaryAutoColumnLimit)) ? Math.min(12, Math.max(1, Math.floor(Number(preset.diaryAutoColumnLimit)))) : undefined,
    diaryAutoColumnReuse: typeof preset.diaryAutoColumnReuse === "boolean" ? preset.diaryAutoColumnReuse : undefined,
    diaryMoveMatches: typeof preset.diaryMoveMatches === "boolean" ? preset.diaryMoveMatches : undefined,
    enabled: typeof preset.enabled === "boolean" ? preset.enabled : undefined,
    communityPack: preset.communityPack && typeof preset.communityPack.packId === "string" ? structuredClone(preset.communityPack) : undefined,
  };
}

export function isBuiltInCategorizerType(value: unknown): value is BuiltInCategorizerType {
  return typeof value === "string" && (BUILTIN_CATEGORIZER_TYPES as readonly string[]).includes(value);
}

function isCategorizerType(value: unknown): value is CategorizerType {
  return (
    value === "disk" ||
    value === "hours" ||
    value === "genre" ||
    value === "tags" ||
    value === "year" ||
    value === "score" ||
    value === "rating" ||
    value === "hltb" ||
    value === "devpub" ||
    value === "flags" ||
    value === "language" ||
    value === "platform" ||
    value === "name" ||
    value === "custom"
  );
}

function save(state: Omit<AutoCategorizeState, "set">) {
  try {
    // Don't persist "fetch" step — reopen to configure
    const s = { ...state, lastStep: state.lastStep === "done" ? "done" : state.lastStep };
    localStorage.setItem("repressurizer-autocategorize", JSON.stringify(s));
  } catch {}
}

export const useAutoCategorizeStore = create<AutoCategorizeState>((set) => ({
  ...load(),
  set: (patch) =>
    set((s) => {
      const next = { ...s, ...patch };
      save(next);
      return next;
    }),
}));
