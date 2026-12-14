import { memo } from "react";
import { categoriesForGame } from "../../lib/collectionIndex";
import { useCategoryStore } from "../../stores/categoryStore";
import { useGameStore } from "../../stores/gameStore";
import { useStatusStore, STATUS_META } from "../../stores/statusStore";
import { useTagsStore } from "../../stores/tagsStore";
import { useFamilyStore } from "../../stores/familyStore";
import { useSettingsStore } from "../../stores/settingsStore";
import type { OwnedGame } from "../../lib/types";
import { Clock, UsersThree } from "@phosphor-icons/react";
import { Tooltip } from "../ui/Tooltip";
import { GameQuickActions, useGameLabels } from "./GameQuickActions";
import { SteamImage } from "./SteamImage";
import { getCategoryColor } from "../../lib/categoryColors";
import { CategoryChip } from "../ui/CategoryChip";
import { useT } from "../../lib/i18n";

interface GameCardProps {
  game: OwnedGame;
  onContextMenu: (e: React.MouseEvent, game: OwnedGame) => void;
  onDoubleClick: (game: OwnedGame) => void;
  onIntent?: () => void;
  onSelectionClick?: (appId: number, shift: boolean) => boolean;
  isPossibleDuplicate?: boolean;
  compact?: boolean;
  infoHeight?: number;
}

export const GameCard = memo(function GameCard({
  game, onContextMenu, onDoubleClick, onIntent, onSelectionClick, isPossibleDuplicate, compact, infoHeight = 98,
}: GameCardProps) {
  const isSelected = useGameStore((s) => !!s.selectedGameIds[game.appid]);
  const toggleGameSelection = useGameStore((s) => s.toggleGameSelection);
  const clearSelection = useGameStore((s) => s.clearSelection);
  const categories = useCategoryStore((s) => categoriesForGame(s.collections, game.appid));
  const categoryColors = useSettingsStore((s) => s.categoryColors ?? {});
  const categoryChipStyle = useSettingsStore((s) => s.categoryChipStyle);
  const removeGameFromCategory = useCategoryStore((s) => s.removeGameFromCategory);
  const status = useStatusStore((s) => s.statuses[game.appid] ?? "none");
  const statusMeta = STATUS_META[status];
  const isFamilyShared = useFamilyStore((s) => s.isFamilyShared(game.appid));
  const t = useT();
  const gameTags = useTagsStore((s) => s.tags[game.appid]) ?? [];
  const labels = useGameLabels(game);
  const statusLabel = t(`status.${status}`);
  const allCatNames = categories.length > 2 ? categories.map((c) => c.name).join(", ") : undefined;

  const handleClick = (e: React.MouseEvent | React.KeyboardEvent) => {
    const isCtrl = e.ctrlKey || e.metaKey;
    if (onSelectionClick?.(game.appid, e.shiftKey)) return;
    if (isCtrl) {
      toggleGameSelection(game.appid);
    } else {
      const store = useGameStore.getState();
      const selectedKeys = Object.keys(store.selectedGameIds);
      if (isSelected && selectedKeys.length === 1) {
        clearSelection();
      } else {
        clearSelection();
        toggleGameSelection(game.appid);
      }
    }
  };

  return (
    <div
      role="option"
      aria-selected={isSelected}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter") { event.preventDefault(); onDoubleClick(game); }
        if (event.key === " ") { event.preventDefault(); handleClick(event); }
      }}
      onDoubleClick={(event) => { if (!event.ctrlKey && !event.metaKey && !event.shiftKey) onDoubleClick(game); }}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", String(game.appid));
        if (!isSelected) {
          clearSelection();
          toggleGameSelection(game.appid);
        }
      }}
      onClick={handleClick}
      onContextMenu={(e) => onContextMenu(e, game)}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      className={`game-card group focus-ring flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl ${
        isSelected
          ? "border border-repressurizer-accent ring-1 ring-inset ring-repressurizer-accent"
          : "border border-repressurizer-border hover:border-repressurizer-text-faint"
      }`}
    >
      {/* Game image */}
      <div className="@container relative min-h-0 flex-1 overflow-hidden bg-repressurizer-surface">
        <SteamImage
          appId={game.appid}
          alt={String(game.name ?? "")}
          kind="header"
          loading="lazy"
          draggable={false}
          className="h-full w-full object-cover"
        />
        {isSelected && (
          <div className="absolute inset-0 bg-repressurizer-accent/15 pointer-events-none" />
        )}
        {status !== "none" && (
          <div className="absolute right-1.5 top-1.5 max-w-[72%] rounded-md bg-repressurizer-surface shadow-pop-sm">
            <span title={statusLabel} className={`block truncate rounded-md px-1.5 py-0.5 text-xs font-medium ${statusMeta.color} ${statusMeta.bg}`}>
              {statusLabel}
            </span>
          </div>
        )}
        {isFamilyShared && (
          <div title={t("games.family")} className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-md bg-repressurizer-surface px-1.5 py-0.5 text-xs font-medium text-repressurizer-text shadow-pop-sm">
            <UsersThree size={12} weight="bold" aria-label={t("games.family")} />
            <span className="hidden @[220px]:inline">{t("games.family")}</span>
          </div>
        )}
        <GameQuickActions game={game} details={t("context.viewDetails")} saves={labels.saves} onDetails={onDoubleClick} overlay />
      </div>

      <div className={`shrink-0 bg-repressurizer-surface ${compact ? "px-2 py-1" : "p-2.5"}`} style={{ height: infoHeight }}>
        <h3 className="text-sm font-medium leading-tight text-repressurizer-text">
          <Tooltip className="block truncate" content={labels.title}>
            {game.name || `#${game.appid}`}
          </Tooltip>
        </h3>
        <p className={`flex items-center gap-1 text-xs text-repressurizer-text-muted ${compact ? "" : "mt-0.5"}`}>
          <Clock size={11} className="shrink-0 text-repressurizer-text-faint" />
          <span className="font-mono tabular-nums">{labels.playtime}</span>
          {(isPossibleDuplicate || game.is_collection_only) && (
            <span className="truncate rounded-md border border-repressurizer-border-subtle px-1 font-mono text-repressurizer-text-muted">
              #{game.appid}
            </span>
          )}
          {game.is_collection_only && (
            <span className="shrink-0 rounded-md bg-repressurizer-surface-raised px-1 font-medium text-repressurizer-text">
              {t("games.local")}
            </span>
          )}
        </p>

        {/* Category chips */}
        <div
          className={`flex items-center gap-1 overflow-hidden ${compact ? "mt-0.5" : "mt-1.5"}`}
          style={{ height: categoryChipStyle.height }}
          title={allCatNames}
        >
          {categories.slice(0, 2).map((cat) => (
            <CategoryChip
              key={cat.key}
              className="min-w-0 shrink!"
              name={String(cat.name ?? "")}
              color={getCategoryColor(cat, categoryColors)}
              settings={categoryChipStyle}
              removeLabel={t("statusbar.removeFrom", { name: String(cat.name ?? "") })}
              onRemove={(e) => {
                e.stopPropagation();
                removeGameFromCategory(cat.key, game.appid);
              }}
            />
          ))}
          {categories.length > 2 && (
            <span className="shrink-0 text-xs text-repressurizer-text-muted font-mono" title={allCatNames}>
              +{categories.length - 2}
            </span>
          )}
        </div>

        {/* Personal tag chips */}
        {gameTags.length > 0 && (
          <div className={`flex h-4 items-center gap-1 overflow-hidden ${compact ? "mt-0.5" : "mt-1"}`}
            title={gameTags.join(", ")}>
            {gameTags.slice(0, 2).map((tag) => (
              <span
                key={tag}
                className="min-w-0 truncate rounded-md bg-repressurizer-surface-raised px-1.5 text-xs text-repressurizer-text-muted"
              >
                {tag}
              </span>
            ))}
            {gameTags.length > 2 && (
              <span className="shrink-0 text-xs text-repressurizer-text-muted font-mono">
                +{gameTags.length - 2}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
