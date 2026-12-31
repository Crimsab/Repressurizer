import { expect, it } from "vitest";
import { DEFAULT_LIST_COLUMNS, isDefaultListColumns, normalizeListColumns, toggleListColumn } from "./listColumns";

it("falls back to the default columns only when nothing was saved", () => {
  expect(normalizeListColumns(undefined)).toEqual(DEFAULT_LIST_COLUMNS);
  expect(normalizeListColumns("playtime")).toEqual(DEFAULT_LIST_COLUMNS);
  expect(normalizeListColumns([])).toEqual([]);
});

it("drops unknown and repeated columns and restores the display order", () => {
  expect(normalizeListColumns(["price", "gone", "playtime", "price", 3])).toEqual(["playtime", "price"]);
});

it("returns to the default set after a column is switched on and off again", () => {
  const added = toggleListColumn(DEFAULT_LIST_COLUMNS, "releaseDate");
  expect(added).toEqual(["steamReviews", "reviewCount", "hltb", "playtime", "releaseDate", "collections"]);
  expect(isDefaultListColumns(added)).toBe(false);
  expect(isDefaultListColumns(toggleListColumn(added, "releaseDate"))).toBe(true);
});
