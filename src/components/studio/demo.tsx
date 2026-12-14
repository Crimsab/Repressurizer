import { createRoot } from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import "../../styles/globals.css";
import Studio from "./Studio";
import { ToastContainer } from "../ui/Toast";
import { useCategoryStore } from "../../stores/categoryStore";
import { useGameStore } from "../../stores/gameStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { useStatusStore, type GameStatus } from "../../stores/statusStore";
import { usePlayHistoryStore } from "../../stores/playHistoryStore";
import { useReviewStore } from "../../stores/reviewStore";
import { useTagsStore } from "../../stores/tagsStore";
import type { OwnedGame, GameDetails, AchievementSummary } from "../../lib/types";
import type { PlaytimeSession } from "../../lib/playHistory";
import type { HltbData } from "../../lib/tauri";
import { getHeaderImageUrl } from "../../lib/tauri";

// Dedicated browser entry. Fixtures are illustrative and never loaded into the desktop profile.
if (isTauri()) throw new Error("Open demo.html in a browser");
const fixtures: [number, string, string, string, string, number, number, number, number, number][] = [
  [1145360, "Hades", "Action", "Roguelike", "Supergiant Games", 2020, 32.4, 23, 26, 49],
  [367520, "Hollow Knight", "Adventure", "Metroidvania", "Team Cherry", 2017, 21.5, 27, 19, 63],
  [1245620, "ELDEN RING", "RPG", "Open World", "FromSoftware", 2022, 78, 59, 25, 42],
  [413150, "Stardew Valley", "Simulation", "Farming", "ConcernedApe", 2016, 56, 53, 18, 49],
  [1091500, "Cyberpunk 2077", "RPG", "Open World", "CD PROJEKT RED", 2020, 12, 25, 8, 57],
  [588650, "Dead Cells", "Action", "Roguelike", "Motion Twin", 2018, 24, 15, 12, 121],
  [105600, "Terraria", "Adventure", "Sandbox", "Re-Logic", 2011, 45, 51, 60, 115],
  [638970, "Yakuza 0", "Action", "Open World", "SEGA", 2018, 4, 32, 4, 55],
  [292030, "The Witcher 3: Wild Hunt", "RPG", "Open World", "CD PROJEKT RED", 2015, 89, 52, 61, 78],
  [620, "Portal 2", "Puzzle", "First-Person", "Valve", 2011, 13, 9, 47, 51],
  [211420, "DARK SOULS", "RPG", "Souls-like", "FromSoftware", 2012, 55, 42, 40, 41],
  [1174180, "Red Dead Redemption 2", "Adventure", "Open World", "Rockstar Games", 2019, 91, 51, 42, 51],
  [1086940, "Baldur’s Gate 3", "RPG", "Turn-Based", "Larian Studios", 2023, 0, 72, 0, 54],
  [504230, "Celeste", "Platformer", "Indie", "Maddy Makes Games", 2018, 0, 8, 0, 32],
  [268910, "Cuphead", "Action", "Platformer", "Studio MDHR", 2017, 0, 10, 0, 42],
  [400, "Portal", "Puzzle", "First-Person", "Valve", 2007, 0, 3, 0, 15],
  [570940, "DARK SOULS REMASTERED", "RPG", "Souls-like", "FromSoftware", 2018, 0, 30, 0, 41],
  [335300, "DARK SOULS II", "RPG", "Souls-like", "FromSoftware", 2015, 0, 36, 0, 38],
  [374320, "DARK SOULS III", "RPG", "Souls-like", "FromSoftware", 2016, 0, 33, 0, 43],
  [261570, "Ori and the Blind Forest", "Adventure", "Metroidvania", "Moon Studios", 2015, 0, 8, 0, 50],
  [1057090, "Ori and the Will of the Wisps", "Adventure", "Metroidvania", "Moon Studios", 2020, 0, 12, 0, 37],
  [20900, "The Witcher: Enhanced Edition", "RPG", "Fantasy", "CD PROJEKT RED", 2008, 0, 35, 0, 0],
  [20920, "The Witcher 2: Assassins of Kings", "RPG", "Fantasy", "CD PROJEKT RED", 2011, 0, 24, 0, 52],
  [414340, "Hellblade: Senua’s Sacrifice", "Adventure", "Story Rich", "Ninja Theory", 2017, 0, 7, 0, 14],
  [250900, "The Binding of Isaac: Rebirth", "Action", "Roguelike", "Nicalis", 2014, 0, 12, 0, 641],
  [632360, "Risk of Rain 2", "Action", "Roguelike", "Hopoo Games", 2020, 0, 11, 0, 118],
  [582010, "Monster Hunter: World", "RPG", "Action", "CAPCOM", 2018, 0, 48, 0, 100],
  [2138330, "Cyberpunk 2077: Phantom Liberty DLC", "RPG", "Expansion", "CD PROJEKT RED", 2023, 0, 13, 0, 0],
];
const art: Record<string, string> = JSON.parse(document.getElementById("artwork")?.textContent || "{}");
const games: Record<number, OwnedGame> = {},
  details: Record<number, GameDetails> = {},
  summaries: Record<number, AchievementSummary> = {},
  data: Record<number, HltbData> = {};
const statuses: Record<number, GameStatus> = {},
  sessions: PlaytimeSession[] = [];
const reviews: Record<number, { rating: number; updatedAt: number }> = {},
  tags: Record<number, string[]> = {};
const now = Math.floor(Date.now() / 1000);
fixtures.forEach(([id, name, genre, tag, dev, year, hours, story, achieved, total], i) => {
  const time = Math.round(hours * 60),
    last = hours ? now - 3600 - i * i * 42300 : 0;
  games[id] = { appid: id, name, img_icon_url: null, playtime_forever: time, rtime_last_played: last };
  details[id] = {
    app_id: id,
    name,
    genres: [genre],
    tags: [tag],
    categories: ["Single-player"],
    developers: [dev],
    publishers: [dev],
    release_date: year + "-05-01",
    metacritic_score: 95 - (i % 11),
    supported_languages: ["English"],
    platforms: { windows: true, linux: i % 2 === 0, mac: false },
    header_image: art[id + "-header"] || getHeaderImageUrl(id),
    capsule_image: art[id + "-library_hero"] || null,
    price_initial: null,
    price_final: null,
    price_currency: null,
    is_free: false,
    deck_status: i % 3 === 1 ? "playable" : "verified",
    full_controller_support: true,
  };
  if (total) summaries[id] = { achieved, total, achievements: [] };
  tags[id] = [tag];
  data[id] = { main_story: story, main_extra: null, completionist: null };
  if (!time) return;
  statuses[id] = i < 8 ? "playing" : "beaten";
  reviews[id] = { rating: 10 - (i % 4), updatedAt: last * 1000 };
  let remain = time;
  for (let j = 0; remain > 0; j++) {
    const minutes = Math.min(remain, 60 + ((j * 19 + i) % 87)),
      playedAt = last - 86400 * j * 3;
    sessions.push({
      id: id + "-" + j,
      appid: id,
      name,
      minutes,
      playedAt,
      observedAt: playedAt,
      previousPlaytime: remain - minutes,
      currentPlaytime: remain,
    });
    remain -= minutes;
  }
});
useGameStore.setState({
  games,
  details,
  installedAppIds: [504230, 620, 588650, 1057090, 1145360, 1086940, 250900, 400, 261570],
  installedLibraryReady: true,
});
useAchievementsStore.setState({ summaries, hydrated: true });
useHltbStore.setState({ data });
useReviewStore.setState({ reviews });
useTagsStore.setState({ tags });
useStatusStore.setState({ statuses });
usePlayHistoryStore.setState({ data: { version: 1, snapshots: {}, sessions }, hydrated: true });
const examples: [string, number[]][] = [
  ["Roguelike", [1145360, 588650]],
  ["Mondi aperti", [1245620, 1091500, 292030]],
  ["Open world", [1245620, 1091500, 292030]],
  ["Classici", []],
  ["Preferiti", [367520, 413150, 620]],
];
useCategoryStore
  .getState()
  .setCollections(
    examples.map(([name, added], i) => ({
      id: "demo-" + i,
      key: "demo-" + i,
      name,
      added,
      removed: [],
      timestamp: now,
      is_deleted: false,
      is_dynamic: false,
    })),
  );
createRoot(document.getElementById("root")!).render(
  <>
    <Studio demo it account="demo-09" />
    <ToastContainer />
  </>,
);
