import { useLayoutEffect, useRef, useState } from "react";
import type { ViewMode } from "../../stores/gameStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { virtualWindow } from "../../lib/virtualWindow";
import { useLibraryDisplay, type LibraryDisplay } from "./libraryDisplay";

export function libraryLayout(width: number, mode: ViewMode, display: LibraryDisplay, chipHeight: number) {
  const compact = display.density === "compact";
  const list = mode === "list";
  const gap = list ? 2 : compact ? 8 : 12;
  const columns = list ? 1 : Math.max(1, Math.floor((width + gap) / (display.coverWidth + gap)));
  const cardWidth = (width - (columns - 1) * gap) / columns;
  const infoHeight = (compact ? 80 : 98) + Math.max(0, chipHeight - 18);
  // One explicit row size for CSS and the virtual spacer, even with missing artwork.
  const rowHeight = list ? (compact ? 30 : 36) : Math.round((cardWidth - 2) * 215 / 460) + infoHeight + 2;
  return { columns, gap, rowHeight, stride: rowHeight + gap, infoHeight, compact };
}

interface Anchor {
  columns: number;
  stride: number;
  top: number;
}

export function anchoredScrollTop(previous: Anchor, columns: number, stride: number) {
  const row = Math.floor(previous.top / previous.stride);
  const fraction = previous.top / previous.stride - row;
  const newRow = Math.floor(row * previous.columns / columns);
  return newRow * stride + Math.floor(fraction * stride);
}

export function useVirtualLibrary(count: number, mode: ViewMode, resetKey: unknown) {
  const display = useLibraryDisplay();
  const chipHeight = useSettingsStore((s) => s.categoryChipStyle.height);
  const containerRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<Anchor | null>(null);
  const previousReset = useRef(resetKey);
  const [viewport, setViewport] = useState({ width: display.coverWidth, height: 800 });
  const [scrollTop, setScrollTop] = useState(0);
  const layout = libraryLayout(viewport.width, mode, display, chipHeight);
  const { columns, stride, gap, rowHeight } = layout;
  const virtual = count > 100;

  useLayoutEffect(() => {
    const container = containerRef.current;
    const scroller = container?.closest<HTMLElement>("[data-library-scroll]");
    if (!container || !scroller) return;
    const measure = () => {
      const width = container.clientWidth;
      const height = scroller.clientHeight;
      setViewport((old) => old.width === width && old.height === height ? old : { width, height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    observer.observe(scroller);
    measure();
    return () => observer.disconnect();
  }, [mode, count]);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const scroller = container?.closest<HTMLElement>("[data-library-scroll]");
    if (!container || !scroller) return;
    // The sticky list header starts below the scroller's top padding.
    const stickyArea = mode === "list"
      ? (container.previousElementSibling?.clientHeight ?? 0) + parseFloat(getComputedStyle(scroller).paddingTop)
      : 0;
    const offset = container.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      + scroller.scrollTop - stickyArea;
    const previous = anchor.current;
    if (previousReset.current !== resetKey) {
      scroller.scrollTop = 0;
      previousReset.current = resetKey;
    } else if (previous && (columns !== previous.columns || stride !== previous.stride)) {
      // Keep the first visible game in view as the user drags the slider.
      scroller.scrollTop = previous.top ? offset + anchoredScrollTop(previous, columns, stride) : 0;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      const top = Math.max(0, scroller.scrollTop - offset);
      anchor.current = { columns, stride, top };
      if (!virtual) return;
      // Scrolling within the same pair of boundary rows doesn't change the mounted games.
      setScrollTop((old) => Math.floor(old / stride) === Math.floor(top / stride)
        && Math.ceil((old + viewport.height) / stride) === Math.ceil((top + viewport.height) / stride)
        ? old : top);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    scroller.addEventListener("scroll", schedule, { passive: true });
    update();
    return () => {
      scroller.removeEventListener("scroll", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [mode, virtual, resetKey, count, columns, stride, viewport.height]);

  const range = virtualWindow(count, columns, stride, scrollTop, viewport.height);
  return {
    containerRef, isVirtual: virtual, compact: layout.compact, infoHeight: layout.infoHeight,
    start: virtual ? range.start : 0, end: virtual ? range.end : count,
    style: {
      gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
      gridAutoRows: rowHeight,
      gap,
      paddingTop: virtual ? range.paddingTop : 0,
      paddingBottom: virtual ? range.paddingBottom : 0,
    },
  };
}
