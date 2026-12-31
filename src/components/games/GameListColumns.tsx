import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, Clock, Columns } from "@phosphor-icons/react";
import { categoriesForGame } from "../../lib/collectionIndex";
import { getHltbHours } from "../../lib/hltb";
import { useT, type TranslationKey } from "../../lib/i18n";
import {
  DEFAULT_LIST_COLUMNS, LIST_COLUMN_IDS, isDefaultListColumns, toggleListColumn, type ListColumnId,
} from "../../lib/listColumns";
import { priceSnapshotForCurrency } from "../../lib/prices";
import { bestAvailableReleaseDate } from "../../lib/releaseDates";
import { compactNumber, fullNumber, STEAM_REVIEW_TONE_CLASS } from "../../lib/steamReviewDisplay";
import { steamReviewTone } from "../../lib/steamRatings";
import type { OwnedGame } from "../../lib/types";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { useCategoryStore } from "../../stores/categoryStore";
import { useGameStore, type SortBy } from "../../stores/gameStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useReviewStore } from "../../stores/reviewStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useSteamRatingsStore } from "../../stores/steamRatingsStore";
import { useTagsStore } from "../../stores/tagsStore";
import { useGameLabels } from "./GameQuickActions";

interface ColumnDefinition {
  label: TranslationKey;
  sort?: SortBy;
  /** Width in pixels once the user has chosen their own columns. */
  width: number;
  /** Text columns share the space that is left. */
  grow?: boolean;
  alignRight?: boolean;
  /** Default columns drop out one by one when the library gets narrow. */
  responsive?: string;
}

const COLUMNS: Record<ListColumnId, ColumnDefinition> = {
  steamReviews: { label: "sort.steamReviews", sort: "steamReviews", width: 160, responsive: "hidden w-36 shrink-0 @[680px]:block @[960px]:w-40" },
  reviewCount: { label: "sort.reviewCount", sort: "reviewCount", width: 112, alignRight: true, responsive: "hidden w-24 shrink-0 @[840px]:block @[960px]:w-32" },
  metacritic: { label: "sort.metacritic", sort: "metacritic", width: 88, alignRight: true },
  userRating: { label: "sort.userRating", sort: "userRating", width: 88, alignRight: true },
  hltb: { label: "sort.hltb", sort: "hltb", width: 96, alignRight: true, responsive: "hidden w-20 shrink-0 @[520px]:block" },
  playtime: { label: "sort.playtime", sort: "playtime", width: 104, alignRight: true, responsive: "w-20 shrink-0" },
  lastPlayed: { label: "sort.lastPlayed", sort: "lastPlayed", width: 104, alignRight: true },
  achievements: { label: "sort.achievements", sort: "achievements", width: 112, alignRight: true },
  releaseDate: { label: "sort.releaseDate", sort: "releaseDate", width: 112, alignRight: true },
  price: { label: "sort.price", sort: "price", width: 96, alignRight: true },
  developer: { label: "detail.developer", width: 160, grow: true },
  genres: { label: "detail.genres", width: 160, grow: true },
  collections: { label: "setup.collections.title", width: 200, grow: true, responsive: "hidden w-1/5 min-w-0 shrink-0 @[400px]:block" },
};

const NAME_WIDTH = 220;
const COLUMN_GAP = 8;
const ROW_PADDING = 24;
const ACTIONS_WIDTH = 56;

interface CellLayout { className: string; style?: CSSProperties }

function cellLayout(id: ListColumnId, custom: boolean): CellLayout {
  const { width, grow, alignRight, responsive } = COLUMNS[id];
  const align = alignRight ? "text-right" : "text-left";
  if (!custom) return { className: `${responsive} ${align}` };
  // Text columns follow right-aligned numbers, so they need a wider gap.
  return { className: `min-w-0 ${align} ${grow ? "pl-3" : ""}`, style: { flex: `${grow ? 1 : 0} 0 ${width}px` } };
}

export function nameCellStyle(custom: boolean): CSSProperties | undefined {
  return custom ? { flex: `2 0 ${NAME_WIDTH}px` } : undefined;
}

export function useListColumns() {
  const columns = useSettingsStore((s) => s.listColumns);
  const custom = !isDefaultListColumns(columns);
  const minWidth = custom
    ? ROW_PADDING + NAME_WIDTH + ACTIONS_WIDTH + (columns.length + 1) * COLUMN_GAP
      + columns.reduce((sum, id) => sum + COLUMNS[id].width, 0)
    : undefined;
  return { columns, custom, minWidth };
}

function useColumnLabel() {
  const t = useT();
  return (id: ListColumnId) => id === "collections" ? `${t(COLUMNS[id].label)} · ${t("detail.tags")}` : t(COLUMNS[id].label);
}

export function GameListHeader() {
  const t = useT();
  const columnLabel = useColumnLabel();
  const { columns, custom } = useListColumns();
  const sortBy = useGameStore((s) => s.sortBy);
  const sortAsc = useGameStore((s) => s.sortAsc);
  const setSortBy = useGameStore((s) => s.setSortBy);
  const toggleSortAsc = useGameStore((s) => s.toggleSortAsc);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  const sortButton = (key: SortBy, label: string, { className, style }: CellLayout) => {
    const active = sortBy === key;
    return (
      <button
        key={key}
        type="button"
        aria-pressed={active}
        title={label}
        style={style}
        onClick={() => (active ? toggleSortAsc() : setSortBy(key))}
        className={`${className} focus-ring truncate transition-colors hover:text-repressurizer-text ${active ? "text-repressurizer-text" : ""}`}
      >
        {label}
        {active && <span aria-hidden="true">{sortAsc ? " ↑" : " ↓"}</span>}
      </button>
    );
  };

  return (
    <div
      data-testid="game-list-header"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setMenu({ x: event.clientX, y: event.clientY });
      }}
      className="sticky top-0 z-10 mb-0.5 flex h-8 items-center gap-2 bg-repressurizer-bg/95 px-3 text-xs font-medium text-repressurizer-text-faint backdrop-blur"
    >
      {sortButton("name", t("sort.name"), { className: "min-w-0 flex-1 text-left", style: nameCellStyle(custom) })}
      {columns.map((id) => {
        const layout = cellLayout(id, custom);
        const { sort } = COLUMNS[id];
        const label = columnLabel(id);
        return sort ? sortButton(sort, label, layout) : (
          <span key={id} className={`${layout.className} truncate`} style={layout.style} title={label}>{label}</span>
        );
      })}
      <span className="flex w-14 shrink-0 justify-end">
        <button
          ref={menuButton}
          type="button"
          title={t("diary.kanban.columns")}
          aria-label={t("diary.kanban.columns")}
          aria-haspopup="menu"
          aria-expanded={menu !== null}
          onClick={(event) => {
            const { right, bottom } = event.currentTarget.getBoundingClientRect();
            setMenu(menu ? null : { x: right, y: bottom + 4 });
          }}
          className="focus-ring inline-flex size-7 items-center justify-center rounded-md hover:bg-repressurizer-surface-raised hover:text-repressurizer-text"
        >
          <Columns size={16} aria-hidden />
        </button>
      </span>
      {menu && <ColumnsMenu {...menu} trigger={menuButton.current} onClose={() => setMenu(null)} />}
    </div>
  );
}

function ColumnsMenu({ x, y, trigger, onClose }: {
  x: number; y: number; trigger: HTMLElement | null; onClose: () => void;
}) {
  const t = useT();
  const columnLabel = useColumnLabel();
  const { columns, custom } = useListColumns();
  const setSettings = useSettingsStore((s) => s.setSettings);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const { offsetWidth, offsetHeight } = ref.current!;
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - offsetWidth - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - offsetHeight - 8)),
    });
  }, [x, y]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const handlePointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !trigger?.contains(target)) onClose();
    };
    document.addEventListener("pointerdown", handlePointer);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      window.removeEventListener("resize", onClose);
    };
    // The header re-renders on every toggle; the listeners belong to one opening of the menu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      onClose();
      trigger?.focus({ preventScroll: true });
      return;
    }
    const items = [...ref.current!.querySelectorAll<HTMLButtonElement>("button:not([disabled])")];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? (index + 1) % items.length
      : event.key === "ArrowUp" ? (index - 1 + items.length) % items.length
      : event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
      : -1;
    if (next < 0) return;
    event.preventDefault();
    items[next].focus();
  };

  const itemClass = "flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-repressurizer-text outline-none transition-colors hover:bg-repressurizer-surface-hover focus-visible:bg-repressurizer-surface-hover";
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={t("diary.kanban.columns")}
      style={position}
      onKeyDown={handleKeyDown}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
      className="fixed z-[100] max-h-[calc(100vh-16px)] min-w-[200px] animate-fade-in overflow-y-auto rounded-xl border border-repressurizer-border bg-repressurizer-surface py-1 shadow-pop"
    >
      {LIST_COLUMN_IDS.map((id) => {
        const checked = columns.includes(id);
        return (
          <button
            key={id}
            type="button"
            role="menuitemcheckbox"
            aria-checked={checked}
            onClick={() => setSettings({ listColumns: toggleListColumn(columns, id) })}
            className={itemClass}
          >
            <Check size={14} weight="bold" aria-hidden className={checked ? "text-repressurizer-accent" : "invisible"} />
            {columnLabel(id)}
          </button>
        );
      })}
      <div role="separator" className="my-1 border-t border-repressurizer-border-subtle" />
      <button
        type="button"
        role="menuitem"
        disabled={!custom}
        onClick={() => {
          setSettings({ listColumns: DEFAULT_LIST_COLUMNS });
          ref.current?.querySelector<HTMLElement>("button")?.focus();
        }}
        className={`${itemClass} disabled:opacity-40`}
      >
        <span className="w-3.5" aria-hidden />
        {t("auto.resetDefaults")}
      </button>
    </div>,
    document.body,
  );
}

const EMPTY = "—";

/** Each cell reads only its own data, so columns that are switched off cost nothing. */
const CELLS: Record<ListColumnId, (props: { game: OwnedGame }) => ReactNode> = {
  steamReviews: function ReviewsCell({ game }) {
    const rating = useSteamRatingsStore((s) => s.ratings[game.appid]);
    if (!rating || rating.total_reviews <= 0) return EMPTY;
    const tone = steamReviewTone(rating);
    return (
      <span className={tone ? STEAM_REVIEW_TONE_CLASS[tone] : undefined} title={`${rating.positive_percentage ?? 0}% · ${fullNumber.format(rating.total_reviews)}`}>
        {rating.review_score_desc || `${rating.positive_percentage ?? 0}%`}
      </span>
    );
  },
  reviewCount: function ReviewCountCell({ game }) {
    const total = useSteamRatingsStore((s) => s.ratings[game.appid]?.total_reviews ?? 0);
    return total > 0 ? compactNumber.format(total) : EMPTY;
  },
  metacritic: function MetacriticCell({ game }) {
    return useGameStore((s) => s.details[game.appid]?.metacritic_score) ?? EMPTY;
  },
  userRating: function UserRatingCell({ game }) {
    const rating = useReviewStore((s) => s.reviews[game.appid]?.rating);
    return rating ? `${rating}/10` : EMPTY;
  },
  hltb: function HltbCell({ game }) {
    const mode = useSettingsStore((s) => s.hltbTimeMode);
    const hours = useHltbStore((s) => getHltbHours(s.data[game.appid], mode));
    if (hours == null) return EMPTY;
    return `${hours >= 100 ? Math.round(hours) : Math.round(hours * 10) / 10}h`;
  },
  playtime: function PlaytimeCell({ game }) {
    return <span className="inline-flex items-center gap-1"><Clock size={11} />{useGameLabels(game).playtime}</span>;
  },
  lastPlayed: function LastPlayedCell({ game }) {
    const t = useT();
    return game.rtime_last_played ? new Date(game.rtime_last_played * 1000).toLocaleDateString() : t("common.never");
  },
  achievements: function AchievementsCell({ game }) {
    const summary = useAchievementsStore((s) => s.summaries[game.appid]);
    if (!summary || summary.total <= 0) return EMPTY;
    return <span title={`${summary.achieved}/${summary.total}`}>{Math.round((summary.achieved / summary.total) * 100)}%</span>;
  },
  releaseDate: function ReleaseDateCell({ game }) {
    const date = useGameStore((s) => bestAvailableReleaseDate(s.details[game.appid]));
    return date ? <span title={date}>{date}</span> : EMPTY;
  },
  price: function PriceCell({ game }) {
    const t = useT();
    const currency = useSettingsStore((s) => s.currency);
    const country = useSettingsStore((s) => s.storeCountryCode);
    const details = useGameStore((s) => s.details[game.appid]);
    const price = priceSnapshotForCurrency(details, currency, country);
    if (price?.is_free) return <span title={t("detail.freeToPlay")}>{t("detail.freeToPlay")}</span>;
    const cents = price?.price_final ?? price?.price_initial;
    if (cents == null) return EMPTY;
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100);
  },
  developer: function DeveloperCell({ game }) {
    const names = useGameStore((s) => s.details[game.appid]?.developers)?.join(", ");
    return names ? <span title={names}>{names}</span> : EMPTY;
  },
  genres: function GenresCell({ game }) {
    const names = useGameStore((s) => s.details[game.appid]?.genres)?.join(", ");
    return names ? <span title={names}>{names}</span> : EMPTY;
  },
  collections: function CollectionsCell({ game }) {
    const categories = useCategoryStore((s) => categoriesForGame(s.collections, game.appid));
    const tags = useTagsStore((s) => s.tags[game.appid]) ?? [];
    const visibleCategories = categories.slice(0, tags.length ? 1 : 3);
    const visibleTags = tags.slice(0, categories.length ? 1 : 2);
    const extra = categories.length + tags.length - visibleCategories.length - visibleTags.length;
    const allLabels = [...categories.map((category) => category.name), ...tags.map((tag) => `#${tag}`)].join(", ");
    return (
      <span className="flex min-w-0 items-center gap-1 overflow-hidden" title={allLabels || undefined}>
        {visibleCategories.map((category) => (
          <span key={category.key} className="min-w-0 truncate rounded-md bg-repressurizer-accent/10 px-1.5 py-0.5 text-xs text-repressurizer-text">
            {category.name}
          </span>
        ))}
        {visibleTags.map((tag) => (
          <span key={tag} className="min-w-0 truncate text-xs text-repressurizer-text-muted">#{tag}</span>
        ))}
        {extra > 0 && <span className="shrink-0 font-mono text-xs text-repressurizer-text-muted">+{extra}</span>}
      </span>
    );
  },
};

export function GameListCells({ game }: { game: OwnedGame }) {
  const { columns, custom } = useListColumns();
  return columns.map((id) => {
    const Cell = CELLS[id];
    const { className, style } = cellLayout(id, custom);
    return (
      <div
        key={id}
        data-column={id}
        style={style}
        className={`${className} truncate text-xs text-repressurizer-text-faint ${COLUMNS[id].alignRight ? "font-mono tabular-nums" : ""}`}
      >
        <Cell game={game} />
      </div>
    );
  });
}
