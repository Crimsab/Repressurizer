import { normalizeLocale } from "../../lib/i18n";
import { HardDrives, Info } from "@phosphor-icons/react";
import type { OwnedGame } from "../../lib/types";
import { useSettingsStore } from "../../stores/settingsStore";
import { openLibraryTool } from "../studio/libraryTools";

const hoursFormat = (locale: string) => new Intl.NumberFormat(locale, {
  minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false,
});
const hours = { en: hoursFormat("en"), it: hoursFormat("it") };

export function useGameLabels(game: OwnedGame) {
  const it = useSettingsStore((s) => normalizeLocale(s.language) === "it");
  return {
    playtime: `${hours[it ? "it" : "en"].format(game.playtime_forever / 60)}h`,
    saves: it ? "Salvataggi" : "Save files",
    title: `${game.name} (#${game.appid})`,
  };
}

interface GameQuickActionsProps {
  game: OwnedGame;
  details: string;
  saves: string;
  onDetails: (game: OwnedGame) => void;
  overlay?: boolean;
}

export function GameQuickActions({ game, details, saves, onDetails, overlay }: GameQuickActionsProps) {
  const button = "focus-ring inline-flex size-7 items-center justify-center rounded-md text-repressurizer-text-muted hover:bg-repressurizer-surface-raised hover:text-repressurizer-text";
  return (
    <div
      className={`flex shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 ${
        overlay ? "absolute bottom-1.5 right-1.5 rounded-lg bg-repressurizer-surface shadow-pop-sm" : ""
      }`}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <button type="button" className={button} title={details} aria-label={`${details} · ${game.name}`}
        onClick={() => onDetails(game)}>
        <Info size={16} aria-hidden />
      </button>
      <button type="button" className={button} title={saves} aria-label={`${saves} · ${game.name}`}
        onClick={() => openLibraryTool("saves", String(game.appid))}>
        <HardDrives size={16} aria-hidden />
      </button>
    </div>
  );
}
