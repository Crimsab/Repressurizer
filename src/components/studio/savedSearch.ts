import type { SteamCollection } from "../../lib/types";
import type { FilterState } from "../../stores/gameStore";
import { advancedKeys, type LibraryCriteria } from "../games/libraryFilter";

export interface SavedSearch extends LibraryCriteria {
  categoryNames: Record<string, string>;
}

export function captureSearch(criteria: LibraryCriteria, collections: SteamCollection[]): SavedSearch {
  // A shelf is a view, not a Steam category. Preserve the actual keys and the original display names.
  const category = criteria.category === "shelves" || criteria.category === "all" ? null : criteria.category;
  const keys = new Set(criteria.advanced ? advancedKeys(criteria.advanced) : []);
  if (category) keys.add(category);
  const categoryNames = Object.fromEntries(
    collections.filter((c) => keys.has(c.key)).map((c) => [c.key, c.name]),
  );
  return structuredClone({ ...criteria, category, categoryNames });
}

export function hasConditions(search: SavedSearch) {
  const { category, filters, advanced, missingPreset } = search;
  return (
    !!category ||
    missingPreset != null ||
    !!(
      advanced &&
      (advancedKeys(advanced).length || advanced.hidden !== "any" || advanced.uncategorized !== "any")
    ) ||
    Object.values(filters).some((value) =>
      Array.isArray(value) ? value.length > 0 : value != null && value !== false && value !== "all",
    )
  );
}

interface Condition {
  preset?: string;
  label: string;
  remove: () => SavedSearch;
}

export function searchConditions(search: SavedSearch, it: boolean): Condition[] {
  const { category, categoryNames, filters: f, advanced } = search;
  const tr = (italian: string, english: string) => (it ? italian : english);
  const conditions: Condition[] = [];
  const add = (label: string, patch: Partial<SavedSearch>) =>
    conditions.push({ label, remove: () => ({ ...search, ...patch }) });
  const filter = (label: string, patch: Partial<FilterState>) => add(label, { filters: { ...f, ...patch } });
  const categoryName = (key: string) => categoryNames[key] || key;
  if (category) {
    const names: Record<string, string> = {
      uncategorized: tr("Non categorizzati", "Uncategorized"),
      backlog: tr("Da giocare", "Backlog"),
      "recently-played": tr("Ultimi 30 giorni", "Last 30 days"),
      "steam-family": tr("Famiglia di Steam", "Steam Family"),
      hidden: tr("Nascosti", "Hidden"),
    };
    add(tr("Categoria", "Category") + " · " + (names[category] || categoryName(category)), {
      category: null,
    });
  }
  if (f.onlyUnplayed) filter(tr("Solo non giocati", "Unplayed only"), { onlyUnplayed: false });
  if (f.installation !== "all")
    filter(
      f.installation === "installed"
        ? tr("Solo installati", "Installed only")
        : tr("Non installati", "Not installed"),
      { installation: "all" },
    );
  const statuses = {
    playing: tr("In corso", "Playing"),
    beaten: tr("Finito", "Beaten"),
    completed: tr("Completato", "Completed"),
    abandoned: tr("Abbandonato", "Abandoned"),
    none: tr("Senza stato", "No status"),
  };
  const platforms = { windows: "Windows", mac: "macOS", linux: "Linux" };
  const or = tr(" o ", " or ");
  if (f.statuses.length) filter(f.statuses.map((s) => statuses[s]).join(or), { statuses: [] });
  if (f.platforms.length) filter(f.platforms.map((p) => platforms[p]).join(or), { platforms: [] });
  for (const tag of f.tagFilter) filter("Tag · " + tag, { tagFilter: f.tagFilter.filter((t) => t !== tag) });

  function range(
    title: string,
    min: number | null,
    max: number | null,
    clear: Partial<FilterState>,
    unit = "",
  ) {
    if (min == null && max == null) return;
    const fmt = (n: number) => n.toLocaleString(it ? "it-IT" : "en-US", { useGrouping: false });
    const text = min == null ? "≤ " + fmt(max!) : max == null ? "≥ " + fmt(min) : fmt(min) + "–" + fmt(max);
    filter(title + " " + text + unit, clear);
  }
  if (!f.onlyUnplayed)
    range(tr("Tempo di gioco", "Playtime"), f.minHours, f.maxHours, { minHours: null, maxHours: null }, " h");
  const mode = {
    main_story: tr("storia", "story"),
    main_extra: tr("storia ed extra", "story and extras"),
    completionist: "100%",
    first_available: tr("primo dato disponibile", "first available"),
  };
  range(
    "HLTB · " + mode[search.hltbTimeMode],
    f.minHltbHours,
    f.maxHltbHours,
    { minHltbHours: null, maxHltbHours: null },
    " h",
  );
  range(tr("Uscita", "Release"), f.minReleaseYear, f.maxReleaseYear, {
    minReleaseYear: null,
    maxReleaseYear: null,
  });
  range("Metacritic", f.minMetacritic, f.maxMetacritic, { minMetacritic: null, maxMetacritic: null });
  range(
    tr("Obiettivi", "Achievements"),
    f.minAchievementPct,
    f.maxAchievementPct,
    { minAchievementPct: null, maxAchievementPct: null },
    "%",
  );
  if (f.onlyFamilyShared) filter(tr("Condivisi in famiglia", "Family shared"), { onlyFamilyShared: false });
  if (f.onlyPossibleDuplicates)
    filter(tr("Possibili duplicati", "Possible duplicates"), { onlyPossibleDuplicates: false });
  if (f.onlyMissingDetails)
    filter(tr("Metadati mancanti", "Missing metadata"), { onlyMissingDetails: false });
  if (f.onlyDelisted)
    filter(tr("Probabilmente rimossi dallo store", "Likely delisted"), { onlyDelisted: false });
  if (f.onlyCollectionOnly)
    filter(tr("Solo raccolta locale", "Local collection only"), { onlyCollectionOnly: false });
  if (search.missingPreset != null)
    add(tr("Preset non disponibile", "Preset unavailable"), { missingPreset: undefined });
  if (advanced) {
    const change = (label: string, patch: Partial<typeof advanced>) => {
      const updated = { ...advanced, ...patch };
      const active =
        advancedKeys(updated).length || updated.hidden !== "any" || updated.uncategorized !== "any";
      conditions.push({
        preset: advanced.name,
        label,
        remove: () => ({ ...search, advanced: active ? updated : null }),
      });
    };
    if (advanced.allowCategoryKeys.length) {
      change(tr("Almeno una", "Any of") + " · " + advanced.allowCategoryKeys.map(categoryName).join(or), {
        allowCategoryKeys: [],
      });
    }
    for (const key of advanced.requireCategoryKeys)
      change(tr("Richiedi ", "Require ") + categoryName(key), {
        requireCategoryKeys: advanced.requireCategoryKeys.filter((k) => k !== key),
      });
    for (const key of advanced.excludeCategoryKeys)
      change(tr("Escludi ", "Exclude ") + categoryName(key), {
        excludeCategoryKeys: advanced.excludeCategoryKeys.filter((k) => k !== key),
      });
    if (advanced.hidden !== "any")
      change(
        advanced.hidden === "require"
          ? tr("Solo nascosti", "Hidden only")
          : tr("Escludi nascosti", "Exclude hidden"),
        { hidden: "any" },
      );
    if (advanced.uncategorized !== "any")
      change(
        advanced.uncategorized === "require"
          ? tr("Senza categoria", "Uncategorized")
          : tr("Con categoria", "Categorized"),
        { uncategorized: "any" },
      );
  }
  return conditions;
}
