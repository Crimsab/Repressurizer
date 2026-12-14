import { create } from "zustand";

export const COVER_WIDTH = { min: 180, max: 360, step: 20 };
export interface LibraryDisplay {
  coverWidth: number;
  density: "compact" | "comfortable";
}

const STORAGE_KEY = "repressurizer-library-display";
export const DEFAULT_DISPLAY: LibraryDisplay = { coverWidth: 240, density: "comfortable" };

function normalize(value: Partial<LibraryDisplay> | null): LibraryDisplay {
  const width = value?.coverWidth;
  const { min, max, step } = COVER_WIDTH;
  return {
    coverWidth: typeof width === "number" && Number.isFinite(width)
      ? Math.min(max, Math.max(min, Math.round(width / step) * step))
      : DEFAULT_DISPLAY.coverWidth,
    density: value?.density === "compact" ? "compact" : "comfortable",
  };
}

function loadDisplay() {
  try {
    return normalize(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_DISPLAY;
  }
}

export const useLibraryDisplay = create<LibraryDisplay>(() => loadDisplay());

export function updateLibraryDisplay(change: Partial<LibraryDisplay>) {
  const next = normalize({ ...useLibraryDisplay.getState(), ...change });
  useLibraryDisplay.setState(next);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Keep the current session usable when webview storage is unavailable.
  }
}
