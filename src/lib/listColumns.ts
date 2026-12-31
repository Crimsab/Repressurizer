/** Every optional column of the library list, in display order. The name column is always shown. */
export const LIST_COLUMN_IDS = [
  "steamReviews", "reviewCount", "metacritic", "userRating", "hltb", "playtime", "lastPlayed",
  "achievements", "releaseDate", "price", "developer", "genres", "collections",
] as const;

export type ListColumnId = (typeof LIST_COLUMN_IDS)[number];

export const DEFAULT_LIST_COLUMNS: ListColumnId[] = ["steamReviews", "reviewCount", "hltb", "playtime", "collections"];

/** Keeps known columns in display order. An empty list is a valid choice: only the name is shown. */
export function normalizeListColumns(value: unknown): ListColumnId[] {
  if (!Array.isArray(value)) return DEFAULT_LIST_COLUMNS;
  return LIST_COLUMN_IDS.filter((id) => value.includes(id));
}

export function toggleListColumn(columns: readonly ListColumnId[], id: ListColumnId): ListColumnId[] {
  return normalizeListColumns(columns.includes(id) ? columns.filter((item) => item !== id) : [...columns, id]);
}

export function isDefaultListColumns(columns: readonly ListColumnId[]): boolean {
  return columns.length === DEFAULT_LIST_COLUMNS.length && DEFAULT_LIST_COLUMNS.every((id) => columns.includes(id));
}
