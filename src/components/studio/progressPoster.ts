import { isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import type { OwnedGame } from "../../lib/types";
import { formatTime, type wrapped } from "./progressModel";

type Summary = ReturnType<typeof wrapped>;

// Keep the preview and the export identical. No remote images (tainted
// canvas), IDs, profiles or journal text ever enter the poster.
export function drawPoster(
  canvas: HTMLCanvasElement, summary: Summary, games: Record<number, OwnedGame>,
  period: string, it: boolean, demo: boolean,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const green = "#68f8be", white = "#effcf7", soft = "#acc4ba", ink = "#071d19";
  const label = (text: string, x: number, y: number, size: number, color: string, width: number, right = false) => {
    ctx.fillStyle = color;
    ctx.textAlign = right ? "right" : "left";
    ctx.font = `600 ${size}px "Geist Variable", system-ui, sans-serif`;
    const chars = Array.from(text);
    if (ctx.measureText(text).width > width) {
      let low = 0, high = chars.length;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (ctx.measureText(chars.slice(0, mid).join("") + "…").width <= width) low = mid;
        else high = mid - 1;
      }
      text = chars.slice(0, low).join("") + "…";
    }
    ctx.fillText(text, x, y);
  };
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  rect(0, 0, 1080, 1080, ink);
  rect(0, 0, 1080, 228, green);
  label("Repressurizer Wrapped", 64, 80, 40, ink, 780);
  label(period, 60, 184, 84, ink, 800);
  // A pixel-art gamepad cut from the title block.
  const pad = [
    "001111000111100", "011111111111110", "111011111110111",
    "110001111101011", "111011111110111", "111110000011111", "111100000001111",
  ];
  pad.forEach((row, y) => Array.from(row).forEach((cell, x) => {
    if (cell === "1") rect(836 + x * 12, 72 + y * 12, 12, 12, ink);
  }));
  label(formatTime(summary.minutes, it), 60, 364, 96, white, 680);
  label(it ? "Tempo registrato" : "Recorded playtime", 64, 426, 36, soft, 620);
  label(String(summary.top.length), 1016, 358, 76, green, 240, true);
  label(it ? "Giochi" : "Games", 1016, 426, 36, soft, 280, true);

  const peak = Math.max(1, ...summary.bins);
  const step = 952 / summary.bins.length;
  summary.bins.forEach((minutes, i) => {
    const height = minutes ? Math.max(8, minutes / peak * 116) : 4;
    rect(64 + i * step, 584 - height, step - 6, height, minutes ? green : "#34544d");
  });
  const locale = it ? "it-IT" : "en-US";
  const month = (n: number) => new Date(2000, n, 1).toLocaleString(locale, { month: "short" });
  label(summary.bins.length === 12 ? month(0) : "1", 64, 628, 30, soft, 160);
  label(summary.bins.length === 12 ? month(11) : String(summary.bins.length), 1016, 628, 30, soft, 160, true);
  summary.top.slice(0, 4).forEach(([id, minutes], i) => {
    const y = 728 + i * 72;
    label(String(i + 1), 64, y, 42, green, 52);
    label(games[id].name, 128, y, 42, white, 600);
    label(formatTime(minutes, it), 1016, y, 36, soft, 276, true);
  });
  rect(64, 990, 952, 2, "#34544d");
  label((it ? "Giorni registrati  " : "Days recorded  ") + summary.days, 64, 1044, 32, green, 380);
  label((it ? "Finiti  " : "Finished  ") + summary.finished.length, 1016, 1044, 32, green, 380, true);
  if (demo) label("Demo", 492, 1044, 32, soft, 180);
  return true;
}

export async function exportPoster(canvas: HTMLCanvasElement, period: string) {
  const base = "repressurizer-wrapped-" + period;
  const image = canvas.toDataURL("image/png");
  if (!image.startsWith("data:image/png;base64,")) throw new Error("PNG encoding failed");
  if (isTauri()) {
    // Desktop has text-only file permission. Embed the raster as a standalone
    // SVG and require a new path so no existing art can be overwritten.
    const path = await save({ defaultPath: base + ".svg", filters: [{ name: "SVG", extensions: ["svg"] }] });
    if (!path) return;
    if (!/\.svg$/i.test(path)) throw new Error("SVG extension required");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><image width="1080" height="1080" href="${image}"/></svg>`;
    await writeTextFile(path, svg, { createNew: true });
    return;
  }
  const link = document.createElement("a");
  link.download = base + ".png";
  link.href = image;
  link.click();
}
