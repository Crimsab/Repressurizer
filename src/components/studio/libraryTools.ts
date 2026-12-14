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
} from "@phosphor-icons/react";

export const libraryTools = [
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
export function openLibraryTool(id: LibraryToolId, seed = "") {
  window.dispatchEvent(new CustomEvent("repressurizer-library-tool", { detail: { id, seed } }));
}
