import { useMemo, useRef, useState } from "react";
import { BookmarkSimple, MagnifyingGlass, ArrowUpLeft } from "@phosphor-icons/react";
import { useGameStore } from "../../stores/gameStore";
import { useCategoryStore } from "../../stores/categoryStore";
import { useAdvancedFilterStore } from "../../stores/advancedFilterStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useT } from "../../lib/i18n";
import { hasAdvancedFilters } from "../../lib/search";
import { parseNaturalSearch } from "../../lib/naturalSearch";
import { NaturalSearchPreview } from "./FilterBar";
import { openLibraryTool } from "../studio/libraryTools";
import { suggestSearch } from "./suggestSearch";

export function LibrarySearch() {
  const t = useT();
  const it = useSettingsStore((s) => s.language === "it");
  const query = useGameStore((s) => s.searchQuery);
  const set = useGameStore((s) => s.setSearchQuery);
  const filtered = useGameStore((s) => s.hasActiveFilters());
  const preset = useAdvancedFilterStore((s) => !!s.activeFilterId);
  const category = useCategoryStore((s) => s.activeCategory);
  const canSave =
    category !== "diary" &&
    category !== "shelves" &&
    !!(query.trim() || filtered || preset || (category && category !== "all"));
  const [show, display] = useState(false);
  const [index, focus] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const [converted, track] = useState<string | null>(null);
  const natural = parseNaturalSearch(query, it);
  const suggestions = useMemo(
    () => (show && !natural ? suggestSearch(query, it) : []),
    [query, it, show, !!natural],
  );
  const visible = show && (!!natural || suggestions.length > 0 || (!!converted && converted === query));
  const choose = (value: string) => {
    set(value);
    focus(-1);
    input.current?.focus();
    display(false);
  };
  const clear = () => {
    display(false);
    focus(-1);
  };
  return (
    <form
      role="search"
      className="relative min-w-0 max-w-md flex-1"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) clear();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (visible && suggestions[index]) {
          choose(suggestions[index]);
          return;
        }
        if (query.trim() && category !== "shelves") useCategoryStore.getState().setActiveCategory("all");
        clear();
      }}
    >
      <MagnifyingGlass
        size={15}
        weight="bold"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-repressurizer-text-faint"
      />
      <input
        type="text"
        data-search-input
        ref={input}
        value={query}
        placeholder={t("header.search")}
        aria-label={t("header.search")}
        autoComplete="off"
        onFocus={() => display(true)}
        onChange={(e) => {
          set(e.target.value);
          track(null);
          display(true);
          focus(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && visible) {
            e.preventDefault();
            e.stopPropagation();
            clear();
          }
          if ((e.key === "ArrowDown" || e.key === "ArrowUp") && suggestions.length) {
            e.preventDefault();
            focus(
              (index + (e.key === "ArrowDown" ? 1 : index < 0 ? 0 : -1) + suggestions.length) % suggestions.length,
            );
          }
        }}
        className={`w-full rounded-lg border bg-repressurizer-bg pl-9 ${canSave ? "pr-9 min-[1190px]:pr-32" : "pr-3"} py-1.5 text-sm text-repressurizer-text placeholder:text-repressurizer-text-faint focus:border-repressurizer-accent focus:outline-none ${hasAdvancedFilters(query) ? "border-repressurizer-accent/50" : "border-repressurizer-border"}`}
      />
      {canSave && (
        <button
          type="button"
          className="btn-press absolute right-1 top-1/2 inline-flex h-7 -translate-y-1/2 items-center gap-1.5 rounded-md px-2 text-xs text-repressurizer-text-muted hover:bg-repressurizer-surface-hover hover:text-repressurizer-accent"
          title={t("library.saveSearch")}
          aria-label={t("library.saveSearch")}
          onClick={() => {
            clear();
            openLibraryTool("lists", query);
          }}
        >
          <BookmarkSimple size={15} />
          <span className="hidden min-[1190px]:inline">{t("library.saveSearch")}</span>
        </button>
      )}
      {visible && (
        <div
          className="absolute left-0 top-full z-50 mt-2 w-[min(400px,calc(100vw-184px))] min-w-44 rounded-xl border border-repressurizer-border bg-repressurizer-surface p-2 shadow-pop"
          onMouseDown={(e) => e.preventDefault()}
        >
          <NaturalSearchPreview it={it} onConvert={track} />
          {!!suggestions.length && (
            <>
              <p className="px-2 py-1 text-xs text-repressurizer-text-faint">{t("library.suggestions")}</p>
              {suggestions.map((value, i) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => choose(value)}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs text-repressurizer-text hover:bg-repressurizer-surface-hover ${index === i ? "bg-repressurizer-surface-hover" : ""}`}
                >
                  <span className="min-w-0 flex-1 truncate">{value}</span>
                  <ArrowUpLeft size={14} />
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </form>
  );
}
