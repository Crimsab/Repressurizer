import { lazy, Suspense, useState, useRef, useEffect } from "react";
import {
  ArrowLeft,
  Books,
  Stack,
  MagicWand,
  ChartLineUp,
  DownloadSimple,
  HardDrives,
  GameController,
  SquaresFour,
  ArrowCounterClockwise,
  Play,
  Plus,
  Check,
  X,
  Globe,
} from "@phosphor-icons/react";
import { open } from "@tauri-apps/plugin-shell";
import { useGameStore } from "../../stores/gameStore";
import { useCategoryStore } from "../../stores/categoryStore";
import { useToastStore } from "../../stores/toastStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useHltbStore } from "../../stores/hltbStore";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { Cover } from "./Cover";
import { Shelves } from "./Shelves";
import { useLocal } from "./useLocal";
import { Deck } from "./Deck";
import logo from "../../../src-tauri/icons/64x64.png";
import "./studio.css";

const Organize = lazy(() => import("./Organize").then((m) => ({ default: m.Organize })));
const Catalog = lazy(() => import("./Catalog").then((m) => ({ default: m.Catalog })));
const Progress = lazy(() => import("./Progress").then((m) => ({ default: m.Progress })));
const Transfers = lazy(() => import("./Transfers").then((m) => ({ default: m.Transfers })));
const SaveVault = lazy(() => import("./SaveVault").then((m) => ({ default: m.SaveVault })));
const Collections = lazy(() => import("./Collections").then((m) => ({ default: m.Collections })));
const Detail = lazy(() =>
  import("../games/game-detail/GameDetailPage").then((m) => ({ default: m.GameDetailPage })),
);
const nav = [
  ["home", SquaresFour, "Scaffali", "Shelves"],
  ["lists", Stack, "Collezioni", "Collections"],
  ["organize", MagicWand, "Organizza", "Organize"],
  ["catalog", Books, "Catalogo", "Catalog"],
  ["progress", ChartLineUp, "Progressi", "Progress"],
  ["transfer", DownloadSimple, "Importa", "Import"],
  ["saves", HardDrives, "Salvataggi", "Save files"],
] as const;
type Page = (typeof nav)[number][0];
interface Props {
  account: string;
  it: boolean;
  demo?: boolean;
  onClose?: () => void;
}
export default function Studio({ account, it: italian, demo = false, onClose }: Props) {
  const [it, language] = useState(italian);
  const tr = (i: string, e: string) => (it ? i : e);
  const [page, setPage] = useState<Page>("home");
  const [seed, setSeed] = useState("");
  const [game, pick] = useState(0);
  const [deck, setDeck] = useState(false);
  const name = useSettingsStore((s) => s.steamPersonaName);
  const count = useCategoryStore((s) => s._history.length);
  const dirty = useCategoryStore((s) => s.dirty);
  const main = useRef<HTMLElement>(null);
  const selected = useGameStore((s) => s.games[game]);
  const [queue, saveQueue] = useLocal<number[]>(account, "queue", []);
  const go = (p: Page, q = "") => {
    setPage(p);
    setSeed(q);
    main.current?.scrollTo(0, 0);
  };
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (deck || game || document.querySelector("dialog[open]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && page === "home") {
        e.preventDefault();
        const search = main.current?.querySelector<HTMLInputElement>("[data-search-input]");
        search?.focus();
        search?.select();
      }
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [deck, game, page]);
  const play = (id: number) => {
    if (demo) {
      pick(id);
      return;
    }
    if (!Number.isSafeInteger(id) || id <= 0 || !useGameStore.getState().games[id]) return;
    void open("steam://rungameid/" + id).catch(() =>
      useToastStore.getState().error(tr("Steam non disponibile", "Steam unavailable")),
    );
  };
  const props = { account, it, demo, onGame: pick, onPlay: play };
  const title = nav.find((n) => n[0] === page)![it ? 2 : 3];
  const loading = (
    <div className="rp-empty" role="status">
      {tr("Caricamento…", "Loading…")}
    </div>
  );
  const control = (
    <button
      className="rp-button rp-controller"
      onClick={() => setDeck(true)}
      aria-label={tr("Modalità controller", "Controller mode")}
    >
      <GameController size={21} />
      <span>Steam Deck</span>
    </button>
  );
  return (
    <div className="rp-studio">
      <aside className="rp-rail">
        <div className="rp-brand">
          <img alt="" src={logo} width={30} height={30} />
          Repressurizer
        </div>
        <nav aria-label={tr("Libreria", "Library")}>
          {nav.map(([key, Icon, i, e], index) => (
            <button
              key={key}
              className={index === 5 ? "rp-divide" : ""}
              aria-current={page === key ? "page" : undefined}
              onClick={() => go(key)}
            >
              <Icon size={20} weight={key === page ? "fill" : "regular"} />
              {tr(i, e)}
            </button>
          ))}
        </nav>
        <div className="rp-account">
          {onClose && (
            <button className="rp-button" onClick={onClose}>
              <ArrowLeft />
              {tr("Torna alla libreria", "Back to library")}
            </button>
          )}
          {demo && (
            <button className="rp-row" onClick={() => language(!it)}>
              <Globe size={18} />
              {tr("Italiano", "English")}
            </button>
          )}
          <div>
            <strong>{demo ? tr("Profilo demo", "Demo profile") : name || account}</strong>
            <p className="rp-muted">{__APP_DISPLAY_VERSION__}</p>
          </div>
        </div>
      </aside>
      <main className="rp-main" ref={main}>
        <div className="rp-content">
          {dirty && (
            <div className="rp-row rp-dirty" role="status">
              {demo
                ? tr("Modifiche nella demo", "Changes in demo")
                : tr("Modifiche in attesa di salvataggio in libreria", "Pending changes in library")}
              {count > 0 && (
                <button className="rp-button rp-end" onClick={() => useCategoryStore.getState().undo()}>
                  <ArrowCounterClockwise />
                  {tr("Annulla", "Undo")}
                </button>
              )}
            </div>
          )}
          <Suspense fallback={loading}>
            {page === "home" ? (
              <Shelves {...props} control={control} edit={(q) => go("lists", q)} imports={() => go("transfer")} />
            ) : (
              <>
                <div className="rp-row rp-head">
                  <h1>{title}</h1>
                  <div className="rp-end">{control}</div>
                </div>
                {page === "lists" ? (
                  <Collections {...props} seed={seed} />
                ) : page === "organize" ? (
                  <Organize {...props} />
                ) : page === "catalog" ? (
                  <Catalog {...props} />
                ) : page === "progress" ? (
                  <Progress {...props} />
                ) : page === "transfer" ? (
                  <Transfers {...props} />
                ) : (
                  <SaveVault {...props} />
                )}
              </>
            )}
          </Suspense>
        </div>
      </main>
      {deck && <Deck {...props} exit={() => setDeck(false)} />}
      {selected && (
        <Suspense fallback={loading}>
          {demo ? (
            <DemoDetail
              id={game}
              it={it}
              close={() => pick(0)}
              queued={queue.includes(game)}
              toggle={() => saveQueue((v) => (v.includes(game) ? v.filter((i) => i !== game) : [...v, game]))}
            />
          ) : (
            <Detail game={selected} onClose={() => pick(0)} />
          )}
        </Suspense>
      )}
    </div>
  );
}

function DemoDetail({
  id,
  it,
  close,
  queued,
  toggle,
}: {
  id: number;
  it: boolean;
  close: () => void;
  queued: boolean;
  toggle: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const g = useGameStore((s) => s.games[id]),
    d = useGameStore((s) => s.details[id]);
  const summary = useAchievementsStore((s) => s.summaries[id]);
  const duration = useHltbStore((s) => s.data[id]?.main_story);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      aria-label={g.name}
      ref={ref}
      className="rp-detail"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <Cover id={id} name={g.name} />
        <div className="rp-stack">
          <div className="rp-row">
            <h2 className="rp-title">{g.name}</h2>
            <button className="rp-button rp-end" aria-label={it ? "Chiudi" : "Close"} onClick={close}>
              <X />
            </button>
          </div>
          <p>
            {d?.genres.join(" · ")} · {d?.developers.join(", ")}
          </p>
          <p className="rp-muted">
            {Math.round(g.playtime_forever / 6) / 10} h {it ? "giocate" : "played"}
            {duration ? " · " + (it ? "Storia" : "Story") + " ≈ " + duration + " h" : ""}
            {summary && " · " + summary.achieved + "/" + summary.total + " " + (it ? "obiettivi" : "achievements")}
          </p>
          <div className="rp-row">
            <button className="rp-action" onClick={toggle}>
              {queued ? <Check /> : <Plus />}
              {queued ? (it ? "In coda" : "In queue") : it ? "Aggiungi alla coda" : "Add to queue"}
            </button>
            <span className="rp-row rp-muted">
              <Play />
              {it ? "Avvio solo nell’app desktop" : "Launch in desktop app"}
            </span>
          </div>
        </div>
      </div>
    </dialog>
  );
}
