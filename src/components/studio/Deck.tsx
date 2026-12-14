import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, GameController } from "@phosphor-icons/react";
import { useGameStore } from "../../stores/gameStore";
import { useShelves } from "./useShelves";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";

export function padKey(pad: Pick<Gamepad, "buttons" | "axes">) {
  const held = (n: number) => pad.buttons[n]?.pressed;
  if (held(1)) return "Escape";
  if (held(0)) return "Enter";
  if (held(4)) return "PageUp";
  if (held(5)) return "PageDown";
  if (held(12) || pad.axes[1] < -0.6) return "ArrowUp";
  if (held(13) || pad.axes[1] > 0.6) return "ArrowDown";
  if (held(14) || pad.axes[0] < -0.6) return "ArrowLeft";
  if (held(15) || pad.axes[0] > 0.6) return "ArrowRight";
  return "";
}
export function Deck({ it, account, demo, exit, onPlay }: StudioProps & { exit: () => void }) {
  const data = useShelves(account, it);
  const details = useGameStore((s) => s.details);
  const [tab, setTab] = useState(0);
  const [index, focus] = useState(0);
  const [confirm, choose] = useState(false);
  const root = useRef<HTMLDialogElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const names = it
    ? ["Tutti", "Installati", "Verificati", "Mai giocati"]
    : ["All", "Installed", "Verified", "Unplayed"];
  const games = useMemo(
    () =>
      tab === 0
        ? data.results
        : data.results.filter(
            (g) =>
              (tab === 1 && data.installed?.has(g.appid)) ||
              (tab === 2 && details[g.appid]?.deck_status === "verified") ||
              (tab === 3 && !g.playtime_forever),
          ),
    [tab, data.results, data.installed, details],
  );
  const i = Math.min(index, Math.max(0, games.length - 1)),
    g = games[i];
  const page = Math.floor(i / 48) * 48;
  const change = (n: number) => {
    choose(false);
    setTab((n + names.length) % names.length);
    focus(0);
  };
  const action = useRef((_key: string) => {});
  action.current = (key) => {
    if (key === "Escape") {
      if (confirm) choose(false);
      else exit();
      return;
    }
    if (key === "Enter" && g) {
      if (!confirm) choose(true);
      else if (!demo) {
        onPlay(g.appid);
        choose(false);
      }
      return;
    }
    if (confirm) return;
    if (key === "PageUp" || key === "PageDown") {
      change(tab + (key === "PageUp" ? -1 : 1));
      return;
    }
    const width = getComputedStyle(grid.current!).gridTemplateColumns.split(" ").length;
    const shift = key === "ArrowUp" ? -width : key === "ArrowDown" ? width : key === "ArrowLeft" ? -1 : 1;
    focus(Math.max(0, Math.min(i + shift, games.length - 1)));
  };
  useEffect(() => {
    const el = root.current!;
    el.showModal();
    const keyboard = (e: KeyboardEvent) => {
      if (
        !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Escape", "PageUp", "PageDown"].includes(
          e.key,
        )
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat || e.key.startsWith("Arrow")) action.current(e.key);
    };
    let frame = 0,
      last = "",
      next = 0;
    const tick = (time: number) => {
      let pad: Gamepad | null | undefined;
      try {
        if (document.hasFocus()) pad = navigator.getGamepads?.().find(Boolean);
      } catch {
        return;
      } // a WebView can disallow this API, keep keyboard controls
      const key = pad ? padKey(pad) : "";
      if (key && (last !== key || (time > next && key.startsWith("Arrow")))) {
        action.current(key);
        next = time + (last === key ? 125 : 320);
      }
      last = key;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener("keydown", keyboard, true);
    return () => {
      window.removeEventListener("keydown", keyboard, true);
      cancelAnimationFrame(frame);
      el.close();
    };
  }, []);
  useEffect(() => {
    const button = root.current?.querySelector<HTMLButtonElement>('[data-active="true"]');
    button?.focus({ preventScroll: true });
    button?.scrollIntoView({ block: "nearest" });
  }, [i, tab, confirm]);
  const back = it ? "Indietro" : "Back";
  return (
    <dialog ref={root} className="rp-deck" onCancel={exit} aria-label={it ? "Modalità controller Steam Deck" : "Steam Deck controller mode"}>
      <div className="rp-row">
        <button className="rp-button" onClick={() => action.current("Escape")}>
          <ArrowLeft />
          {back}
        </button>
        <GameController size={30} /> Steam Deck{" "}
        <div className="rp-tabs rp-end">
          {names.map((n, j) => (
            <button key={n} aria-pressed={tab === j} onClick={() => change(j)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      {confirm && g ? (
        <article className="rp-stack">
          <Cover id={g.appid} name={g.name} />
          <h1>{g.name}</h1>
          <p>
            {details[g.appid]?.deck_status || "—"} · {Math.round(g.playtime_forever / 6) / 10} h
          </p>
          {demo ? (
            <p>
              {it ? "L’avvio su Steam è disponibile nell’app desktop." : "Steam launch is available on desktop."}
            </p>
          ) : (
            <button className="rp-action" data-active="true" onClick={() => action.current("Enter")}>
              {it ? "Avvia su Steam" : "Launch on Steam"}
            </button>
          )}
        </article>
      ) : (
        <div ref={grid} className="rp-grid">
          {games.slice(page, page + 48).map((game, j) => (
            <button
              className="rp-tile"
              key={game.appid}
              data-active={j + page === i}
              onClick={() => {
                focus(j + page);
                choose(true);
              }}
            >
              <Cover name={game.name} id={game.appid} />
              <b>{game.name}</b>
            </button>
          ))}
          {!g && <p>{it ? "Nessun gioco" : "No games"}</p>}
        </div>
      )}
      <footer className="rp-row">
        <b>
          {g ? i + 1 : 0} / {games.length}
        </b>
        <span className="rp-end">LB / RB · {it ? "Filtri" : "Filters"}</span>
        <kbd>A</kbd>
        {it ? "Apri" : "Open"}
        <kbd>B</kbd>
        {back}
      </footer>
    </dialog>
  );
}
