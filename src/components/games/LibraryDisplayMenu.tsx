import { normalizeLocale } from "../../lib/i18n";
import { useEffect, useId, useRef, useState } from "react";
import { SlidersHorizontal } from "@phosphor-icons/react";
import { useGameStore } from "../../stores/gameStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { Tooltip } from "../ui/Tooltip";
import { COVER_WIDTH, DEFAULT_DISPLAY, updateLibraryDisplay, useLibraryDisplay } from "./libraryDisplay";

export function LibraryDisplayMenu() {
  const it = useSettingsStore((s) => normalizeLocale(s.language) === "it");
  const grid = useGameStore((s) => s.viewMode === "grid");
  const { coverWidth, density } = useLibraryDisplay();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = it ? "Aspetto della libreria" : "Library display";

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);

  return (
    <div ref={root} className="relative hidden min-[720px]:flex" onKeyDown={(event) => {
      if (open && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      <Tooltip content={label} className="inline-flex">
        <button ref={trigger} type="button" aria-label={label} aria-expanded={open}
          aria-haspopup="dialog" aria-controls={open ? id : undefined}
          className="btn-press focus-ring flex size-8 items-center justify-center rounded-lg border border-repressurizer-border text-repressurizer-text-muted transition-colors hover:bg-repressurizer-surface-hover hover:text-repressurizer-text aria-expanded:bg-repressurizer-accent/15 aria-expanded:text-repressurizer-accent"
          onClick={() => setOpen((value) => !value)}>
          <SlidersHorizontal size={16} aria-hidden />
        </button>
      </Tooltip>
      {open && (
        <div id={id} role="dialog" aria-label={label}
          className="absolute left-1/2 top-full z-50 mt-1.5 w-64 -translate-x-1/2 space-y-3 rounded-xl border border-repressurizer-border bg-repressurizer-surface p-3 text-xs text-repressurizer-text shadow-pop">
          <div className="flex items-center justify-between">
            <span className="font-medium">{it ? "Densità" : "Density"}</span>
            <button type="button" className="focus-ring rounded-md text-repressurizer-text-muted hover:text-repressurizer-text disabled:opacity-50"
              disabled={density === DEFAULT_DISPLAY.density && (!grid || coverWidth === DEFAULT_DISPLAY.coverWidth)}
              onClick={() => updateLibraryDisplay(grid ? DEFAULT_DISPLAY : { density: DEFAULT_DISPLAY.density })}>
              {it ? "Ripristina" : "Reset"}
            </button>
          </div>
          <div className="flex gap-1 rounded-lg bg-repressurizer-bg p-1" role="group" aria-label={it ? "Densità" : "Density"}>
            {(["compact", "comfortable"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={density === value}
                className="focus-ring flex-1 rounded-md py-1.5 text-repressurizer-text-muted hover:text-repressurizer-text aria-pressed:bg-repressurizer-surface-raised aria-pressed:text-repressurizer-text"
                onClick={() => updateLibraryDisplay({ density: value })}>
                {value === "compact" ? (it ? "Compatta" : "Compact") : (it ? "Confortevole" : "Comfortable")}
              </button>
            ))}
          </div>
          {grid && (
            <label className="block">
              <span className="flex justify-between gap-2">
                {it ? "Larghezza minima copertine" : "Minimum cover width"}
                <span aria-hidden className="tabular-nums text-repressurizer-text-muted">{coverWidth} px</span>
              </span>
              <input type="range" {...COVER_WIDTH} value={coverWidth} aria-valuetext={`${coverWidth} px`}
                className="focus-ring mt-2 block w-full cursor-pointer accent-repressurizer-accent"
                onChange={(event) => updateLibraryDisplay({ coverWidth: event.target.valueAsNumber })} />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
