import {
  Books,
  ChartLineUp,
  DownloadSimple,
  FirstAidKit,
  GameController,
  HardDrives,
  MagicWand,
  Stack,
  Rows,
  ClockCounterClockwise,
} from "@phosphor-icons/react";

export const libraryTools = [
  ["history", ClockCounterClockwise, "Cronologia modifiche", "Change history"],
  ["shelves", Rows, "Scaffali", "Shelves"],
  ["lists", Stack, "Cartelle e collezioni dinamiche", "Folders & smart collections"],
  ["examples", MagicWand, "AutoCat da esempi", "AutoCat from examples"],
  ["doctor", FirstAidKit, "Library Doctor", "Library Doctor"],
  ["catalog", Books, "Serie, edizioni, DLC e immagini", "Series, editions, DLC & artwork"],
  ["progress", ChartLineUp, "Game DNA, Wrapped, sfide e calendario", "Game DNA, Wrapped, challenges & calendar"],
  ["transfer", DownloadSimple, "Importa da altre piattaforme", "Import other platforms"],
  ["saves", HardDrives, "Salvataggi", "Save files"],
  ["controller", GameController, "Modalità controller Steam Deck", "Steam Deck controller mode"],
] as const;
export type LibraryToolId = (typeof libraryTools)[number][0];
const toolKeywords: Partial<Record<LibraryToolId, string>> = {
  transfer: "Epic Games GOG Playnite CSV JSON TSV",
  saves: "backup restore PCGamingWiki ripristino",
  progress: "agenda riepilogo",
  catalog: "SteamGridDB copertine",
};

export function toolAliases(id: LibraryToolId) {
  const [, , italian, english] = libraryTools.find(([key]) => key === id)!;
  return [italian, english, toolKeywords[id]].filter(Boolean).join(" ");
}

export function openLibraryTool(id: LibraryToolId, seed?: string) {
  window.dispatchEvent(new CustomEvent("repressurizer-library-tool", { detail: { id, seed } }));
}

// An explicit search for a sub-page should land there directly.
export function toolDestination(id: string, query: string) {
  const q = query.toLowerCase();
  if (id === "progress") {
    if (/wrapped|riepilog/.test(q)) return "wrapped";
    if (/calendar|agenda/.test(q)) return "calendar";
    if (/sfid|challeng/.test(q)) return "challenges";
  }
  if (id === "catalog") {
    if (/edizion|edition/.test(q)) return "editions";
    if (/dlc/.test(q)) return "dlc";
    if (/immagin|artwork|copertin/.test(q)) return "art";
  }
  return undefined;
}
