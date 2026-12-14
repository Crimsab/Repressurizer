import type { OwnedGame, GameDetails, AchievementSummary, HltbTimeMode } from "./types";
import type { GameStatus } from "../stores/statusStore";
import type { GameReview } from "../stores/reviewStore";
import type { FamilyLibraryApp, HltbData, ProtonDbSummary } from "./tauri";
import { parseNaturalSearch, searchTokens } from "./naturalSearch";
import { getHltbHours } from "./hltb";
import { bestAvailableReleaseDate } from "./releaseDates";
import { matchesProtonDbFilter, normalizeProtonDbTier, type ProtonDbTier } from "./protondb";

type PlatformKey = "windows" | "mac" | "linux";

type Minimum = "minHours" | "minHltbHours" | "minRating" | "minMetacritic" | "minAchievementPct";
type Maximum = "maxHours" | "maxHltbHours" | "maxRating" | "maxMetacritic" | "maxAchievementPct";

interface NumericFilter {
  excludeMin?: boolean;
  excludeMax?: boolean;
  min?: number;
  max?: number;
}

export interface SearchFilter {
  text: string;
  exclusive?: Partial<Record<Minimum | Maximum, boolean>>;
  installed?: boolean;
  deck?: "verified" | "playable" | "compatible" | "unsupported";
  nameRegex?: RegExp;
  invalidRegex?: boolean;
  appId?: NumericFilter;
  genre?: string;
  category?: string;
  status?: GameStatus;
  minHours?: number;
  maxHours?: number;
  minHltbHours?: number;
  maxHltbHours?: number;
  tag?: string;
  dev?: string;
  pub?: string;
  releaseDate?: NumericFilter;
  releaseYear?: NumericFilter;
  minRating?: number;
  maxRating?: number;
  minMetacritic?: number;
  maxMetacritic?: number;
  minAchievementPct?: number;
  maxAchievementPct?: number;
  platform?: PlatformKey;
  family?: boolean;
  duplicate?: boolean;
  missingDetails?: boolean;
  delisted?: boolean;
  protonDb?: { tier: ProtonDbTier; atLeast: boolean };
  /** Diary/Kanban placement, independent from the Steam play status. */
  diaryStatus?: "backlog" | "playing" | "finished" | "abandoned" | "archived";
}

export interface MatchContext {
  /** Absent until the local installation scan has completed. */
  installedAppIds?: ReadonlySet<number>;
  hltbData?: Record<number, HltbData>;
  hltbTimeMode?: HltbTimeMode;
  achievements?: Record<number, AchievementSummary>;
  familyApps?: Record<number, FamilyLibraryApp>;
  duplicateAppIds?: Set<number>;
  delistedAppIds?: Set<number>;
  protonDb?: Record<number, ProtonDbSummary>;
  /** appId -> derived Diary placement (Kanban status). */
  diaryStatuses?: Record<number, SearchFilter["diaryStatus"]>;
}

function stripQuotes(value: string): string {
  return value.replace(/^"|"$/g, "");
}

function parseBoolean(value: string): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "n", "off"].includes(normalized)) return false;
  return undefined;
}

function parseNumericFilter(value: string): NumericFilter | undefined {
  const trimmed = value.trim();
  const range = trimmed.match(/^(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)$/);
  if (range) {
    return { min: Number(range[1]), max: Number(range[2]) };
  }

  const op = trimmed.match(/^(>=|<=|>|<|=)?\s*(-?\d+(?:\.\d+)?)$/);
  if (!op) return undefined;

  const n = Number(op[2]);
  if (!Number.isFinite(n)) return undefined;

  switch (op[1]) {
    case ">": return { min: n, excludeMin: true };
    case ">=":
      return { min: n };
    case "<": return { max: n, excludeMax: true };
    case "<=":
      return { max: n };
    case "=":
    default:
      return { min: n, max: n };
  }
}

function applyNumericFilter(
  target: SearchFilter,
  value: string,
  minKey: Minimum,
  maxKey: Maximum
) {
  const parsed = parseNumericFilter(value);
  if (!parsed) return;
  if (parsed.min !== undefined) {
    target[minKey] = parsed.min;
    if (parsed.excludeMin) (target.exclusive ??= {})[minKey] = true;
    else if (target.exclusive) delete target.exclusive[minKey];
  }
  if (parsed.max !== undefined) {
    target[maxKey] = parsed.max;
    if (parsed.excludeMax) (target.exclusive ??= {})[maxKey] = true;
    else if (target.exclusive) delete target.exclusive[maxKey];
  }
}

function matchesBounds(value: number | null | undefined, filter: SearchFilter, minKey: Minimum, maxKey: Maximum): boolean {
  const min = filter[minKey];
  const max = filter[maxKey];
  if (min == null && max == null) return true;
  if (value == null || !Number.isFinite(value)) return false;
  if (min != null && (value < min || (value === min && filter.exclusive?.[minKey]))) return false;
  if (max != null && (value > max || (value === max && filter.exclusive?.[maxKey]))) return false;
  return true;
}

function parseRegexToken(token: string): RegExp | null {
  if (!token.startsWith("/")) return null;
  const lastSlash = token.lastIndexOf("/");
  if (lastSlash <= 0) return null;

  const pattern = token.slice(1, lastSlash);
  const flags = token.slice(lastSlash + 1);
  if (!/^[dgimsuvy]*$/.test(flags)) return null;
  return new RegExp(pattern, flags);
}

export function extractReleaseYear(releaseDate: string | null | undefined): number | null {
  if (!releaseDate) return null;
  const year = releaseDate.match(/\b(19|20)\d{2}\b/)?.[0];
  return year ? Number(year) : null;
}

export function extractReleaseTimestamp(releaseDate: string | null | undefined): number | null {
  if (!releaseDate) return null;
  const iso = releaseDate.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (iso) return parseDateValue(iso);
  // Steam's human-readable dates describe calendar days, not local instants.
  const day = new Date(releaseDate);
  if (!Number.isFinite(day.getTime())) return null;
  return Date.UTC(day.getFullYear(), day.getMonth(), day.getDate());
}

function parseDateValue(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseDateFilter(value: string): NumericFilter | undefined {
  const trimmed = value.trim();
  const range = trimmed.match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/);
  if (range) {
    const min = parseDateValue(range[1]);
    const max = parseDateValue(range[2]);
    if (min != null && max != null) return { min, max };
  }

  const op = trimmed.match(/^(>=|<=|>|<|=)?\s*(\d{4}-\d{2}-\d{2})$/);
  if (!op) return undefined;
  const date = parseDateValue(op[2]);
  if (date == null) return undefined;

  switch (op[1]) {
    case ">": return { min: date, excludeMin: true };
    case ">=":
      return { min: date };
    case "<": return { max: date, excludeMax: true };
    case "<=":
      return { max: date };
    case "=":
    default:
      return { min: date, max: date };
  }
}

function matchesNumeric(value: number | null | undefined, filter: NumericFilter | undefined): boolean {
  if (!filter) return true;
  if (value == null || !Number.isFinite(value)) return false;
  if (filter.min !== undefined && (value < filter.min || (value === filter.min && filter.excludeMin))) return false;
  if (filter.max !== undefined && (value > filter.max || (value === filter.max && filter.excludeMax))) return false;
  return true;
}

export function normalizeSearchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(?:[a-zA-Z]\.){3,}/g, (match) => match.replace(/\./g, ""))
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

// Zustand replaces games, metadata and tag lists on edits. Weak keys let a
// previous profile go out of scope without retaining its index.
const libraryText = new WeakMap<OwnedGame, {
  details?: GameDetails; tags?: string[]; status: GameStatus; name: string;
  local?: boolean; text: string;
}>();
const normalizedQueries = new WeakMap<SearchFilter, { source: string; text: string }>();

function matchesSearchText(target: string, query: string): boolean {
  if (!query) return true;
  if (target.includes(query)) return true;
  if (!query.includes(" ")) return false;
  return query.split(" ").every((token) => target.includes(token));
}

/**
 * Parse a search query string into structured filters.
 *
 * Examples:
 *   /final.*vii/i genre:rpg released:2013..2020 hours:>10
 *   appid:39140 platform:windows family:true duplicate:true
 */
export function parseSearchQuery(query: string): SearchFilter {
  const filter: SearchFilter = { text: "" };
  const textParts: string[] = [];
  const canonical = parseNaturalSearch(query)?.query ?? query;
  const tokens = searchTokens(canonical);

  for (const token of tokens) {
    if (token.startsWith("/")) {
      try {
        const regex = parseRegexToken(token);
        if (regex) {
          filter.nameRegex = regex;
        } else {
          filter.invalidRegex = true;
        }
      } catch {
        filter.invalidRegex = true;
      }
      continue;
    }

    const colonIdx = token.indexOf(":");
    if (colonIdx === -1) {
      textParts.push(stripQuotes(token));
      continue;
    }

    const key = token.slice(0, colonIdx).toLowerCase();
    const value = stripQuotes(token.slice(colonIdx + 1));

    switch (key) {
      case "appid":
      case "app":
      case "id":
        filter.appId = parseNumericFilter(value);
        break;
      case "genre":
        filter.genre = value.toLowerCase();
        break;
      case "cat":
      case "category":
        filter.category = value.toLowerCase();
        break;
      case "status":
        if (["playing", "beaten", "completed", "abandoned", "none"].includes(value.toLowerCase())) {
          filter.status = value.toLowerCase() as GameStatus;
        }
        break;
      case "diary":
      case "diarystatus":
      case "diary-status": {
        const diaryStatus = value.toLowerCase();
        if (["backlog", "playing", "finished", "abandoned", "archived"].includes(diaryStatus)) {
          filter.diaryStatus = diaryStatus as NonNullable<SearchFilter["diaryStatus"]>;
        }
        break;
      }
      case "hours":
      case "playtime":
        applyNumericFilter(filter, value, "minHours", "maxHours");
        break;
      case "hltb":
      case "hltbmain":
        applyNumericFilter(filter, value, "minHltbHours", "maxHltbHours");
        break;
      case "tag":
        filter.tag = value.toLowerCase();
        break;
      case "dev":
      case "developer":
        filter.dev = value.toLowerCase();
        break;
      case "pub":
      case "publisher":
        filter.pub = value.toLowerCase();
        break;
      case "year":
        filter.releaseYear = parseNumericFilter(value);
        break;
      case "released":
      case "release":
      case "date":
        filter.releaseDate = parseDateFilter(value);
        filter.releaseYear = filter.releaseDate ? undefined : parseNumericFilter(value);
        break;
      case "rating":
      case "myrating":
        applyNumericFilter(filter, value, "minRating", "maxRating");
        break;
      case "meta":
      case "metacritic":
        applyNumericFilter(filter, value, "minMetacritic", "maxMetacritic");
        break;
      case "ach":
      case "achievement":
      case "achievements":
        applyNumericFilter(filter, value, "minAchievementPct", "maxAchievementPct");
        break;
      case "platform": {
        const platform = value.toLowerCase();
        if (platform === "windows" || platform === "win") filter.platform = "windows";
        if (platform === "mac" || platform === "macos") filter.platform = "mac";
        if (platform === "linux" || platform === "steamdeck" || platform === "deck") filter.platform = "linux";
        break;
      }
      case "installed":
        filter.installed = parseBoolean(value);
        break;
      case "deck": {
        const status = value.toLowerCase();
        if (status === "verified" || status === "playable" || status === "compatible" || status === "unsupported") {
          filter.deck = status;
        }
        break;
      }
      case "family":
        filter.family = parseBoolean(value);
        break;
      case "duplicate":
      case "duplicates":
      case "dupe":
        filter.duplicate = parseBoolean(value) ?? true;
        break;
      case "missing":
      case "metadata":
        filter.missingDetails = parseBoolean(value) ?? true;
        break;
      case "delisted":
        filter.delisted = parseBoolean(value) ?? true;
        break;
      case "protondb":
      case "proton": {
        const trimmed = value.trim().toLowerCase();
        const atLeast = trimmed.endsWith("+");
        const tier = normalizeProtonDbTier(atLeast ? trimmed.slice(0, -1) : trimmed);
        if (tier) {
          filter.protonDb = { tier, atLeast };
        }
        break;
      }
      default:
        textParts.push(token);
    }
  }

  filter.text = textParts.join(" ").trim();
  return filter;
}

/** Check if a game matches the parsed search filter */
export function matchesFilter(
  game: OwnedGame,
  details: GameDetails | undefined,
  statuses: Record<number, GameStatus>,
  tags: Record<number, string[]>,
  reviews: Record<number, GameReview>,
  filter: SearchFilter,
  context: MatchContext = {}
): boolean {
  if (filter.invalidRegex) return false;

  const gameStatus = statuses[game.appid] ?? "none";
  if (filter.installed !== undefined && context.installedAppIds?.has(game.appid) !== filter.installed) return false;
  if (filter.deck) {
    const status = details?.deck_status;
    if (filter.deck === "compatible" ? status !== "verified" && status !== "playable" : status !== filter.deck) return false;
  }
  if (filter.nameRegex) {
    filter.nameRegex.lastIndex = 0;
    if (!filter.nameRegex.test(`${game.name} ${details?.name ?? ""}`.trim())) return false;
  }
  if (!matchesNumeric(game.appid, filter.appId)) return false;

  if (filter.genre) {
    if (!details?.genres.some((g) => g.toLowerCase().includes(filter.genre!))) return false;
  }

  if (filter.category) {
    const category = filter.category;
    if (!details?.categories.some((c) => {
      const value = c.toLowerCase();
      return value.includes(category) || (category === "local co-op" && value === "shared/split screen co-op");
    })) return false;
  }

  if (filter.status) {
    if (gameStatus !== filter.status) return false;
  }

  if (filter.diaryStatus && context.diaryStatuses?.[game.appid] !== filter.diaryStatus) return false;

  // Collection-only placeholders carry a synthetic zero, not recorded playtime.
  if (!matchesBounds(game.is_collection_only ? null : game.playtime_forever / 60, filter, "minHours", "maxHours")) return false;

  if (filter.minHltbHours != null || filter.maxHltbHours != null) {
    const hours = getHltbHours(context.hltbData?.[game.appid], context.hltbTimeMode ?? "main_story");
    if (hours == null || hours <= 0 || !matchesBounds(hours, filter, "minHltbHours", "maxHltbHours")) return false;
  }

  if (filter.tag) {
    const gameTags = tags[game.appid] ?? [];
    if (!gameTags.some((t) => t.toLowerCase().includes(filter.tag!))) return false;
  }

  if (filter.dev) {
    if (!details?.developers.some((d) => d.toLowerCase().includes(filter.dev!))) return false;
  }

  if (filter.pub) {
    if (!details?.publishers.some((p) => p.toLowerCase().includes(filter.pub!))) return false;
  }

  if (filter.releaseDate || filter.releaseYear) {
    const releaseDate = bestAvailableReleaseDate(details);
    if (filter.releaseDate && !matchesNumeric(extractReleaseTimestamp(releaseDate), filter.releaseDate)) return false;
    if (filter.releaseYear && !matchesNumeric(extractReleaseYear(releaseDate), filter.releaseYear)) return false;
  }

  if (!matchesBounds(reviews[game.appid]?.rating, filter, "minRating", "maxRating")) return false;
  if (!matchesBounds(details?.metacritic_score, filter, "minMetacritic", "maxMetacritic")) return false;

  if (filter.minAchievementPct != null || filter.maxAchievementPct != null) {
    const summary = context.achievements?.[game.appid];
    if (!summary || summary.total <= 0) return false;
    const pct = (summary.achieved / summary.total) * 100;
    if (!matchesBounds(pct, filter, "minAchievementPct", "maxAchievementPct")) return false;
  }

  if (filter.platform && !details?.platforms[filter.platform]) return false;

  if (filter.family !== undefined) {
    const app = context.familyApps?.[game.appid];
    const isFamilyShared = !!app && app.is_family_shared && app.exclude_reason === 0;
    if (isFamilyShared !== filter.family) return false;
  }

  if (filter.duplicate !== undefined) {
    const isDuplicate = context.duplicateAppIds?.has(game.appid) ?? false;
    if (isDuplicate !== filter.duplicate) return false;
  }

  if (filter.missingDetails !== undefined) {
    const isMissing = !details;
    if (isMissing !== filter.missingDetails) return false;
  }

  if (filter.delisted !== undefined) {
    const isDelisted = context.delistedAppIds?.has(game.appid) ?? false;
    if (isDelisted !== filter.delisted) return false;
  }

  if (filter.protonDb) {
    if (!matchesProtonDbFilter(context.protonDb?.[game.appid], filter.protonDb)) return false;
  }

  // Build and normalize the metadata string only for surviving text searches.
  if (!filter.text) return true;
  let query = normalizedQueries.get(filter);
  if (!query || query.source !== filter.text) {
    query = { source: filter.text, text: normalizeSearchText(filter.text) };
    normalizedQueries.set(filter, query);
  }
  const gameTags = tags[game.appid];
  const cached = libraryText.get(game);
  if (cached && cached.details === details && cached.status === gameStatus && cached.tags === gameTags &&
      cached.name === game.name && cached.local === game.is_collection_only) {
    return matchesSearchText(cached.text, query.text);
  }
  const searchableName = normalizeSearchText(
    [
      game.name,
      details?.name,
      game.appid,
      game.is_collection_only ? "local only collection only" : "",
      gameStatus !== "none" ? gameStatus : "",
      ...(details?.genres ?? []),
      ...(details?.tags ?? []),
      ...(details?.categories ?? []),
      ...(details?.developers ?? []),
      ...(details?.publishers ?? []),
      ...(details?.supported_languages ?? []),
      ...Object.entries(details?.platforms ?? {})
        .filter(([, supported]) => supported)
        .map(([platform]) => platform),
      ...(tags[game.appid] ?? []),
    ].join(" ")
  );
  libraryText.set(game, { details, tags: gameTags, status: gameStatus, name: game.name,
    local: game.is_collection_only, text: searchableName });
  return matchesSearchText(searchableName, query.text);
}

/** Check if a query string contains any advanced filters */
export function hasAdvancedFilters(query: string): boolean {
  return /(^|\s)\/.+\/[dgimsuvy]*($|\s)|\b(appid|app|id|genre|cat|category|status|diary|diarystatus|diary-status|hours|playtime|hltb|hltbmain|tag|dev|developer|pub|publisher|year|released|release|date|rating|myrating|meta|metacritic|ach|achievement|achievements|platform|installed|deck|family|duplicate|duplicates|dupe|missing|metadata|delisted|protondb|proton):/i.test(query) || parseNaturalSearch(query) !== null;
}
