import { describe, expect, it } from "vitest";
import { getDiaryStatus } from "../components/diary/diaryShared";
import { parseNaturalSearch } from "./naturalSearch";
import { hasAdvancedFilters, matchesFilter, parseSearchQuery, type MatchContext } from "./search";
import type { GameDetails, OwnedGame } from "./types";

const game: OwnedGame = {
  appid: 42, name: "Portal 2", playtime_forever: 180, rtime_last_played: 1, img_icon_url: null,
};
const details: GameDetails = {
  app_id: 42, name: game.name, genres: ["Action"], categories: ["Online Co-op", "Single-player"],
  platforms: { windows: true, mac: true, linux: true }, metacritic_score: 95,
  release_date: "Apr 18, 2011", developers: ["Valve"], publishers: ["Valve"],
  supported_languages: [], header_image: null, capsule_image: null, price_initial: null,
  price_final: null, price_currency: null, is_free: false, deck_status: "verified",
};
const context: MatchContext = {
  installedAppIds: new Set([42]),
  hltbData: { 42: { main_story: 8, main_extra: 12, completionist: 24 } },
  achievements: { 42: { achieved: 1, total: 2, achievements: [] } },
};

function match(query: string, overrides: MatchContext = {}, detail: GameDetails | null = details, owned = game) {
  return matchesFilter(owned, detail ?? undefined, {}, {}, {}, parseSearchQuery(query), { ...context, ...overrides });
}

describe("natural library search", () => {
  it.each([
    ["Mostrami i giochi che non ho mai giocato", "Show me games I have never played", "hours:0"],
    ["GDR mai giocati sotto le 10 ore per Linux", "Unplayed RPGs under 10h on Linux", "genre:rpg hours:0 hltb:<10 platform:linux"],
    ["Giochi installati da finire in meno di 9 ore", "Installed games I can finish in under 9 hours", "installed:true hltb:<9"],
    ["Giochi con più di 2,5 ore giocate", "Games played for more than 2.5 hours", "hours:>2.5"],
    ["Giochi di strategia tra 3 e 8 ore", "Strategy games between 3 and 8 hours", "genre:strategy hltb:3..8"],
    ["Giochi con Metacritic almeno 90", "Games with Metacritic at least 90", "meta:>=90"],
    ["Cooperativa online, usciti dal 2010 al 2015", "Online co-op released between 2010 and 2015", 'category:"online co-op" year:2010..2015'],
    ["Giochi d’azione usciti dopo il 2010", "Action games released after 2010", "genre:action year:>2010"],
    ["Giochi brevi nel backlog", "Short games in my backlog", "hltb:<10 diary:backlog"],
    ["Giochi brevi sotto le 6 ore", "Short games under 6 hours", "hltb:<6"],
    ["Giochi da finire in 5 ore", "Games I can finish in 5 hours", "hltb:<=5"],
    ["Giochi non installati", "Games not installed", "installed:false"],
    ["Giochi verificati su Steam Deck", "Steam Deck verified games", "deck:verified"],
    ["Giochi senza metadati", "Games with missing metadata", "missing:true"],
    ["Giochi con voto almeno 7", "Games with my rating at least 7", "rating:>=7"],
    ["Giochi con obiettivi sotto il 50%", "Games with achievements below 50%", "ach:<50"],
    ["Giochi con ProtonDB almeno gold", "Games with ProtonDB gold+", "protondb:gold+"],
    ["Giochi con controller", "Games with controller support", "category:controller"],
    ["Giochi archiviati", "Archived games", "diary:archived"],
    ["Giochi in corso", "Games I'm playing", "status:playing"],
  ])("converts %s and %s to the same filters", (italian, english, canonical) => {
    const expected = parseSearchQuery(canonical);
    for (const phrase of [italian, english]) {
      const preview = parseNaturalSearch(phrase);
      expect(preview, phrase).not.toBeNull();
      expect(preview?.text).toBe("");
      expect(hasAdvancedFilters(phrase)).toBe(true);
      expect(parseSearchQuery(phrase)).toEqual(expected);
      expect(parseSearchQuery(preview!.query)).toEqual(expected);
      expect(parseNaturalSearch(preview!.query)).toBeNull();
      expect(match(phrase)).toBe(match(canonical));
    }
  });

  it("uses the display locale independently from the query language", () => {
    const query = "games played over 2.5 hours";
    expect(parseNaturalSearch(query, true)?.labels).toEqual(["Tempo di gioco > 2,5 h"]);
    expect(parseNaturalSearch(query)?.labels).toEqual(["Played > 2.5 h"]);
    expect(parseNaturalSearch("giochi brevi")?.needsData).toBe(true);
    expect(parseNaturalSearch("giochi senza metadati")?.needsData).toBe(false);
  });

  it("keeps literal titles, regex, metadata text and manual operators", () => {
    for (const input of ["", "RPG", "RPG Maker", "tag:classic RPG", "Windows", "A Short Hike", "12 Hours", "S.T.A.L.K.E.R.",
      "The Last of Us", "Abandoned", "tag:unplayed", 'dev:"Never Played"', "/unplayed/i", '"never played"',
      "giochi non completati", "RPG or strategy games", "installed games not installed", "genre:rpg action games"]) {
      expect(parseNaturalSearch(input), input).toBeNull();
    }
    expect(match('installed "Portal 2" dev:"Valve" /portal/i')).toBe(true);
    expect(match("installed games /bad[/")).toBe(false);
    expect(parseNaturalSearch("unplayed Dungeons and Dragons")?.text).toBe("Dungeons and Dragons");
    expect(parseSearchQuery("giochi installati da Marte").text).toBe("Marte");
    expect(parseSearchQuery('installed "never played"').text).toBe("never played");
  });

  it("applies strict boundaries and keeps inclusive ranges", () => {
    for (const field of ["hours:3", "hltb:8", "year:2011", "meta:95", "ach:50", "appid:42", "date:2011-04-18"]) {
      const [key, value] = field.split(":");
      for (const operator of ["<", ">"]) {
        expect(match(`${key}:${operator}${value}`), field).toBe(false);
        expect(match(`${key}:${operator}=${value}`), field).toBe(true);
      }
    }
    expect(match("played less than 3 hours")).toBe(false);
    expect(match("played at most 3 hours")).toBe(true);
    expect(match("between 4 and 8 hours")).toBe(true);
    expect(match("under 9 hours", { hltbTimeMode: "completionist" })).toBe(false);
    expect(match("under 9 hours")).toBe(true);
    expect(match("hours:>3 hours:>=3")).toBe(true);
  });

  it("keeps missing values out of comparisons and negative installation tests", () => {
    expect(match("unplayed", {}, null, { ...game, playtime_forever: 0 })).toBe(true);
    expect(match("unplayed", {}, null, { ...game, playtime_forever: 0, is_collection_only: true })).toBe(false);
    expect(match("my rating below 9")).toBe(false);
    expect(match("under 10 hours", { hltbData: {} })).toBe(false);
    expect(match("short games", { hltbData: { 42: { main_story: 0, completionist: null, main_extra: null } } })).toBe(false);
    expect(match("achievements below 90%", { achievements: {} })).toBe(false);
    expect(match("metacritic below 99", {}, { ...details, metacritic_score: null })).toBe(false);
    expect(match("released before 2019", {}, null)).toBe(false);
    expect(match("missing metadata", {}, null)).toBe(true);
    expect(match("installed", { installedAppIds: undefined })).toBe(false);
    expect(match("non installati", { installedAppIds: undefined })).toBe(false);
    expect(match("non installati", { installedAppIds: new Set() })).toBe(true);
    expect(match("installati")).toBe(true);
  });

  it("keeps local co-op separate from online-only support", () => {
    expect(match("cooperativa locale")).toBe(false);
    expect(match("local co-op", {}, { ...details, categories: ["Shared/Split Screen Co-op"] })).toBe(true);
    expect(match("cooperativa online")).toBe(true);
    expect(parseSearchQuery("unplayed The Witcher").text).toBe("The Witcher");
  });

  it("uses actual Deck status even if Linux is supported", () => {
    expect(match("games for Steam Deck", {}, { ...details, deck_status: "unknown" })).toBe(false);
    expect(match("games for Steam Deck", {}, { ...details, deck_status: "playable" })).toBe(true);
    expect(match("verified on Deck", {}, { ...details, deck_status: "playable" })).toBe(false);
  });

  it("matches the derived diary column independently from playtime", () => {
    const diaryStatuses = { 42: getDiaryStatus(game, "none", {
      decision: "backlog", priority: "normal", updatedAt: 1, markedBacklog: true,
    }) };
    expect(match("giochi nel backlog", { diaryStatuses })).toBe(true);
    expect(match("diary:playing", { diaryStatuses })).toBe(false);
    expect(match("unplayed", { diaryStatuses })).toBe(false);
    expect(match("giochi nel backlog", { diaryStatuses: {} })).toBe(false);
  });
});
