import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  CaretDown,
  Check,
  CheckCircle,
  Clock,
  Cloud,
  Funnel,
  HardDrives,
  Hourglass,
  ListChecks,
  Play,
  Prohibit,
  SlidersHorizontal,
  Sparkle,
  SquaresFour,
  Tag,
  Trophy,
  X,
} from "@phosphor-icons/react";
import { useT, type TranslationKey } from "../../lib/i18n";
import type { FilterState } from "../../stores/gameStore";
import { useGameStore } from "../../stores/gameStore";
import { useAdvancedFilterStore } from "../../stores/advancedFilterStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useTagsStore } from "../../stores/tagsStore";
import "./quickFilters.css";

const modes = [
  ["all", "filter.installation.all", SquaresFour],
  ["installed", "library.installed", HardDrives],
  ["not_installed", "library.notInstalled", Cloud],
] as const;
const progress = [
  ["playing", Play],
  ["beaten", CheckCircle],
  ["completed", Trophy],
  ["abandoned", Prohibit],
] as const;
const advancedFlags = [
  ["onlyFamilyShared", "filter.familyShared"],
  ["onlyPossibleDuplicates", "filter.possibleDuplicates"],
  ["onlyMissingDetails", "filter.missingMetadata"],
  ["onlyDelisted", "filter.likelyDelisted"],
  ["onlyCollectionOnly", "filter.localCollectionOnly"],
] as const;
type Change = (values: Partial<FilterState>) => void;
type Panel = "hours" | "duration" | "statuses" | "tags" | "active";
type Chip = { label: string; remove: () => void };
type Props = { filters: FilterState; setFilters: Change; clear: () => void; advanced: () => void };
const rangeText = (low: number | null, high: number | null, unit = "") => {
  if (low === null && high === null) return "";
  if (low === high) return low + unit;
  return (low === null ? "≤ " + high : high === null ? "≥ " + low : low + "–" + high) + unit;
};

function activeChips(f: FilterState, change: Change, t: ReturnType<typeof useT>) {
  const chips: Chip[] = [];
  const add = (label: string, values: Partial<FilterState>) => chips.push({ label, remove: () => change(values) });
  if (f.onlyUnplayed) add(t("library.unplayed"), { onlyUnplayed: false });
  if (f.installation !== "all")
    add(t(f.installation === "installed" ? "library.installed" : "library.notInstalled"), { installation: "all" });
  for (const status of f.statuses)
    add(t(`status.${status}` as TranslationKey), { statuses: f.statuses.filter((s) => s !== status) });
  for (const tag of f.tagFilter) add("#" + tag, { tagFilter: f.tagFilter.filter((v) => v !== tag) });
  const time = rangeText(f.minHours, f.maxHours, " h");
  if (time) add(t("filter.hours") + " " + time, { minHours: null, maxHours: null });
  const hltb = rangeText(f.minHltbHours, f.maxHltbHours, " h");
  if (hltb) add("HLTB " + hltb, { minHltbHours: null, maxHltbHours: null });
  const quick = chips.length;
  const year = rangeText(f.minReleaseYear, f.maxReleaseYear);
  if (year) add(t("filter.release") + " " + year, { minReleaseYear: null, maxReleaseYear: null });
  const meta = rangeText(f.minMetacritic, f.maxMetacritic);
  if (meta) add("Metacritic " + meta, { minMetacritic: null, maxMetacritic: null });
  const ach = rangeText(f.minAchievementPct, f.maxAchievementPct, "%");
  if (ach) add(t("toolbar.achievements") + " " + ach, { minAchievementPct: null, maxAchievementPct: null });
  for (const platform of f.platforms) add(platform, { platforms: f.platforms.filter((p) => p !== platform) });
  for (const [key, label] of advancedFlags) if (f[key]) add(t(label), { [key]: false });
  return { chips, quick };
}

function RangePicker({
  duration,
  filters: f,
  change,
  close,
}: {
  duration: boolean;
  filters: FilterState;
  change: Change;
  close: () => void;
}) {
  const t = useT();
  const min = duration ? f.minHltbHours : f.minHours,
    max = duration ? f.maxHltbHours : f.maxHours;
  const [lo, setLo] = useState(min?.toString() ?? "");
  const [hi, setHi] = useState(max?.toString() ?? "");
  const apply = (a: number | null, b: number | null) => {
    change(duration ? { minHltbHours: a, maxHltbHours: b } : { minHours: a, maxHours: b, onlyUnplayed: false });
    close();
  };
  const label = t(duration ? "library.duration" : "library.hoursPlayed");
  return (
    <form
      className="lf-picker"
      onSubmit={(e) => {
        e.preventDefault();
        apply(lo ? Number(lo) : null, hi ? Number(hi) : null);
      }}
    >
      <strong>
        {label}
        {duration ? " · HLTB" : ""}
      </strong>
      <div className="lf-ranges">
        {[
          [0, 5],
          [5, 10],
          [10, 25],
          [25, null],
        ].map(([a, b]) => (
          <button type="button" className="lf-btn" key={a} onClick={() => apply(a, b)}>
            {rangeText(a, b, " h")}
          </button>
        ))}
      </div>
      <div className="lf-inputs">
        <input
          type="number"
          step="any"
          min={0}
          max={hi || undefined}
          aria-label={label + " min"}
          placeholder="min"
          value={lo}
          onChange={(e) => setLo(e.target.value)}
        />
        <span>–</span>
        <input
          type="number"
          step="any"
          min={lo || 0}
          aria-label={label + " max"}
          placeholder="max"
          value={hi}
          onChange={(e) => setHi(e.target.value)}
        />{" "}
        h
      </div>
      <div className="lf-buttons">
        <button type="button" className="lf-btn" onClick={() => apply(null, null)}>
          {t("filter.clear")}
        </button>
        <button type="submit" className="lf-btn" data-active="true">
          {t("common.done")}
        </button>
      </div>
    </form>
  );
}

export function QuickFilters({ filters: f, setFilters: change, clear, advanced }: Props) {
  const t = useT();
  const ready = useGameStore((s) => s.installedLibraryReady);
  const hasDurations = useHltbStore((s) => {
    for (const id in s.data) if (s.data[id]) return true;
    return false;
  });
  const saved = useAdvancedFilterStore((s) => s.filters.find((item) => item.id === s.activeFilterId));
  const rawTags = useTagsStore((s) => s.tags);
  const tags = useMemo(
    () => [...new Set([...Object.values(rawTags).flat(), ...f.tagFilter])].sort(),
    [rawTags, f.tagFilter],
  );
  const { chips, quick } = activeChips(f, change, t);
  if (saved)
    chips.push({ label: saved.name, remove: () => useAdvancedFilterStore.getState().setActiveFilterId(null) });
  const [panel, setPanel] = useState<Panel | null>(null);
  const [tagSearch, setTagSearch] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);
  const row = useRef<HTMLDivElement>(null),
    popover = useRef<HTMLDivElement>(null);
  const label = t("filter.installation.title");
  const show = (event: MouseEvent<HTMLButtonElement>, next: Panel) => {
    trigger.current = event.currentTarget;
    setTagSearch("");
    setPanel(panel === next ? null : next);
  };
  const close = () => {
    setPanel(null);
    trigger.current?.focus({ preventScroll: true });
  };
  const hasHltb = hasDurations || f.minHltbHours !== null || f.maxHltbHours !== null;
  const plays = rangeText(f.minHours, f.maxHours, " h");
  const duration = rangeText(f.minHltbHours, f.maxHltbHours, " h");
  const statusTitle = progress.map(([s]) => t(`status.${s}`)).join(" / ");
  // Fit the actual translated labels and chosen sidebar width. No second row or horizontal scrolling.
  useLayoutEffect(() => {
    const el = row.current!;
    let disposed = false;
    const fit = () => {
      if (disposed || !el.clientWidth) return;
      for (let step = 0; step <= 6; step++) {
        el.dataset.fit = String(step);
        if (el.scrollWidth <= el.clientWidth + 1) break;
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    void document.fonts.ready.then(fit);
    return () => {
      disposed = true;
      observer.disconnect();
    };
  }, [
    plays,
    duration,
    hasHltb,
    t("library.installed"),
    t("filter.advanced"),
    chips.length,
    tags.length,
    f.statuses.length,
  ]);
  useLayoutEffect(() => {
    if (!panel || !popover.current || !trigger.current) return;
    const anchor = trigger.current,
      node = popover.current;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const bounds = node.offsetParent?.getBoundingClientRect();
      if (!bounds || !rect.width) {
        setPanel(null);
        return;
      }
      node.style.left =
        Math.max(8, Math.min(rect.left, window.innerWidth - node.offsetWidth - 8)) - bounds.left + "px";
    };
    const away = (event: Event) => {
      if (!node.contains(event.target as Node) && !anchor.contains(event.target as Node)) setPanel(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(row.current!);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", escape);
    node.querySelector<HTMLElement>("input,button")?.focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", escape);
    };
  }, [panel]);
  const statusButtons = progress.map(([id, Icon]) => {
    const checked = f.statuses.includes(id),
      name = t(`status.${id}`);
    return (
      <button
        key={id}
        type="button"
        className="lf-btn"
        title={name}
        aria-label={name}
        aria-pressed={checked}
        onClick={() => change({ statuses: checked ? f.statuses.filter((v) => v !== id) : [...f.statuses, id] })}
      >
        <Icon size={15} weight={checked ? "fill" : "regular"} />
        <span>{name}</span>
      </button>
    );
  });
  const labels = {
    hours: t("library.hoursPlayed"),
    duration: t("library.duration"),
    tags: t("filter.tags"),
    statuses: statusTitle,
    active: t("library.activeFilters"),
  };
  return (
    <div className="lf-bar">
      <div className="lf-row" ref={row} role="group" aria-label={t("filter.title")}>
        <button
          className="lf-btn lf-overview"
          title={labels.active}
          aria-label={labels.active}
          aria-expanded={panel === "active"}
          data-active={chips.length > 0}
          onClick={(e) => (chips.length ? show(e, "active") : advanced())}
        >
          <Funnel size={16} weight={chips.length ? "fill" : "regular"} />
          {chips.length ? <b>{chips.length}</b> : <span>{t("filter.title")}</span>}
        </button>
        <button
          className="lf-btn lf-range"
          aria-label={labels.hours + " " + plays}
          title={labels.hours + " " + plays}
          aria-expanded={panel === "hours"}
          data-active={!!plays}
          onClick={(e) => show(e, "hours")}
        >
          <Clock size={15} />
          <span>{plays || t("filter.hours").replace(/[:：]$/, "")}</span>
          <CaretDown size={11} />
        </button>
        <button
          className="lf-btn lf-unplayed"
          title={t("filter.unplayedOnly")}
          aria-label={t("filter.unplayedOnly")}
          aria-pressed={f.onlyUnplayed}
          onClick={() =>
            change({
              onlyUnplayed: !f.onlyUnplayed,
              ...(!f.onlyUnplayed ? { minHours: null, maxHours: null } : {}),
            })
          }
        >
          <Sparkle size={14} />
          <span>{t("library.unplayed")}</span>
        </button>
        <div role="group" aria-label={label} className="lf-install">
          {modes.map(([id, key, Icon]) => (
            <button
              type="button"
              key={id}
              aria-label={t(key)}
              title={label + " · " + t(key)}
              disabled={!ready && id !== "all"}
              aria-pressed={f.installation === id}
              className="lf-btn"
              onClick={() => change({ installation: id })}
            >
              <Icon size={14} weight={f.installation === id ? "fill" : "regular"} />
              <span>{t(key)}</span>
            </button>
          ))}
        </div>
        <div className="lf-status">{statusButtons}</div>
        <button
          className="lf-btn lf-status-menu"
          aria-label={statusTitle}
          title={statusTitle}
          aria-expanded={panel === "statuses"}
          data-active={!!f.statuses.length}
          onClick={(e) => show(e, "statuses")}
        >
          <ListChecks size={16} />
          {!!f.statuses.length && f.statuses.length}
        </button>
        {hasHltb && (
          <button
            className="lf-btn lf-range"
            title={labels.duration + " · HLTB " + duration}
            aria-label={labels.duration + " · HLTB " + duration}
            aria-expanded={panel === "duration"}
            data-active={!!duration}
            onClick={(e) => show(e, "duration")}
          >
            <Hourglass size={15} />
            <span>{duration || "HLTB"}</span>
            <CaretDown size={11} />
          </button>
        )}
        {!!tags.length && (
          <button
            className="lf-btn lf-tag"
            title={labels.tags}
            aria-label={labels.tags}
            aria-expanded={panel === "tags"}
            data-active={!!f.tagFilter.length}
            onClick={(e) => show(e, "tags")}
          >
            <Tag size={15} />
            {f.tagFilter.length || null}
          </button>
        )}
        <button
          className="lf-btn lf-advanced"
          aria-label={t("filter.advanced")}
          title={t("filter.advanced")}
          data-active={chips.length > quick}
          onClick={advanced}
        >
          <SlidersHorizontal size={16} />
          <span>{t("filter.advanced")}</span>
        </button>
        {!!chips.length && (
          <button
            className="lf-btn lf-reset"
            title={t("filter.advanced.clearAll")}
            aria-label={t("filter.clear")}
            onClick={clear}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {panel && (
        <div ref={popover} className="lf-pop" role="dialog" aria-label={labels[panel]}>
          {panel === "active" && (
            <>
              <strong>{labels.active}</strong>
              <div className="lf-chips">
                {chips.map(({ label, remove }, i) => (
                  <button
                    className="lf-btn"
                    key={i + label}
                    onClick={() => {
                      remove();
                      if (chips.length === 1) close();
                    }}
                  >
                    {label}
                    <X size={13} />
                  </button>
                ))}
              </div>
            </>
          )}
          {panel === "statuses" && <div className="lf-chips">{statusButtons}</div>}
          {panel === "tags" && (
            <>
              <input
                aria-label={labels.tags}
                placeholder={labels.tags}
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
              />
              <div className="lf-chips">
                {tags
                  .filter((tag) => tag.toLowerCase().includes(tagSearch.toLowerCase()))
                  .map((tag) => {
                    const active = f.tagFilter.includes(tag);
                    return (
                      <button
                        key={tag}
                        className="lf-btn"
                        aria-pressed={active}
                        onClick={() =>
                          change({
                            tagFilter: active ? f.tagFilter.filter((v) => v !== tag) : [...f.tagFilter, tag],
                          })
                        }
                      >
                        {active && <Check size={12} />}
                        {tag}
                      </button>
                    );
                  })}
              </div>
            </>
          )}
          {(panel === "hours" || panel === "duration") && (
            <RangePicker duration={panel === "duration"} filters={f} change={change} close={close} />
          )}
        </div>
      )}
    </div>
  );
}
