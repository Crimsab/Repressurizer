import { createContext, useContext, useState, useMemo, useRef, type ReactNode } from "react";
import {
  MagnifyingGlass,
  SlidersHorizontal,
  CaretLeft,
  CaretRight,
  Play,
  ArrowRight,
  Plus,
  Check,
  Clock,
  Trophy,
  X,
  Lightning,
} from "@phosphor-icons/react";
import { useGameStore } from "../../stores/gameStore";
import { useAchievementsStore } from "../../stores/achievementsStore";
import { useCustomArtworkStore } from "../../stores/customArtworkStore";
import { NaturalSearchPreview } from "../layout/FilterBar";
import type { OwnedGame } from "../../lib/types";
import { useLocal } from "./useLocal";
import { useShelves } from "./useShelves";
import { externalKey, type ExternalGame } from "./transfersData";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";
import type { Row } from "./shelvesModel";

const Queue = createContext<{ ids: Set<number>; toggle: (id: number) => void } | null>(null);
interface Props extends StudioProps {
  control: ReactNode;
  edit: (query?: string) => void;
  imports: () => void;
}
const hours = (g: OwnedGame, it: boolean) =>
  Number((g.playtime_forever / 60).toFixed(1)).toLocaleString(it ? "it-IT" : "en-US") + " h";
export function Shelves(props: Props) {
  const { it, account, control, edit, imports } = props;
  const tr = (i: string, e: string) => (it ? i : e);
  const { layout, rows: sourceRows, results, raw, query, list } = useShelves(account, it);
  const [queue, saveQueue] = useLocal<number[]>(account, "queue", []);
  const [ext] = useLocal<ExternalGame[]>(account, externalKey, []);
  const set = useGameStore((s) => s.setSearchQuery);
  const [expanded, expand] = useState("");
  const [limit, more] = useState(24);
  const [slide, move] = useState(0);
  const queueControls = useMemo(
    () => ({
      ids: new Set(queue),
      toggle: (id: number) => saveQueue((v) => (v.includes(id) ? v.filter((i) => i !== id) : [...v, id])),
    }),
    [queue, saveQueue],
  );
  const pinned = useMemo(() => new Map(list.map((g) => [g.appid, g])), [list]);
  const rows = useMemo(() => {
    const rows = new Map(sourceRows);
    if (queue.length)
      rows.set("queue", {
        id: "queue",
        name: tr("In coda", "Up next"),
        games: queue.map((i) => pinned.get(i)).filter((g) => !!g),
      });
    return rows;
  }, [pinned, queue, sourceRows, it]);

  const focus = rows.get(expanded);

  const games = raw.trim() ? results : focus?.games;
  const candidates = rows.get("recent")!.games;
  const featured = (candidates.length ? candidates : list).slice(0, 5);
  const index = slide % Math.max(1, featured.length);
  const featuredId = featured[index]?.appid;
  const visible = useMemo(() => {
    const seen = new Set([featuredId]);
    return ["queue", ...layout.order].flatMap((id) => {
      const row = rows.get(id);
      if (!row?.games.length) return [];
      const games = row.id === "queue" ? row.games : uniqueFirst(row.games, seen);
      for (const g of games.slice(0, 4)) seen.add(g.appid);
      return [{ ...row, games }];
    });
  }, [layout.order, rows, featuredId]);
  const external = ext.filter(
    (e) =>
      !query ||
      e.name.toLowerCase().includes(query.toLowerCase()) ||
      e.platform.toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Queue.Provider value={queueControls}>
      <div className="rp-row rp-head">
        <h1>{tr("Scaffali", "Shelves")}</h1>
        {props.demo && (
          <label className="rp-search">
            <MagnifyingGlass size={19} />
            <input
              type="search"
              data-search-input
              aria-label={tr("Cerca nella libreria", "Search library")}
              value={raw}
              onChange={(e) => {
                expand("");
                more(24);
                set(e.target.value);
              }}
              placeholder={tr("Cerca giochi, generi o «mai giocati»", "Search games, genres or “unplayed”")}
            />
          </label>
        )}
        <button
          className="rp-button"
          onClick={() => edit()}
          aria-label={tr("Gestisci scaffali", "Manage shelves")}
          title={tr("Gestisci scaffali", "Manage shelves")}
        >
          <SlidersHorizontal size={20} />
        </button>
        {control}
      </div>
      {games ? (
        <div className="rp-stack">
          <div className="rp-row">
            <button
              className="rp-button"
              aria-label={tr("Chiudi risultati", "Close results")}
              onClick={() => {
                expand("");
                set("");
              }}
            >
              <X />
            </button>
            <h2 className="rp-title">
              {raw.trim() ? tr("Risultati", "Results") : focus?.name} · {games.length}
            </h2>
            {raw.trim() && (
              <button className="rp-action rp-end" onClick={() => edit(raw)}>
                <Lightning />
                {tr("Salva ricerca", "Save search")}
              </button>
            )}
          </div>
          {raw.trim() && <NaturalSearchPreview it={it} />}
          <div className="rp-grid">
            {games.slice(0, limit).map((g) => (
              <Tile key={g.appid} {...props} game={g} />
            ))}
          </div>
          {limit < games.length && (
            <button className="rp-button" onClick={() => more(limit + 24)}>
              {tr("Altri giochi", "More games")}
            </button>
          )}
          {!games.length && !external.length && (
            <p className="rp-empty">
              {tr("Nessuna corrispondenza. Prova con meno filtri.", "No matches. Try fewer filters.")}
            </p>
          )}
        </div>
      ) : (
        <>
          {featured.length > 0 && (
            <Feature
              key={featured[index].appid}
              {...props}
              game={featured[index]}
              total={featured.length}
              index={index}
              move={move}
            />
          )}
          {visible.map(
            (r) =>
              r && (
                <Shelf
                  key={r.id}
                  {...props}
                  row={r}
                  expand={() => {
                    expand(r.id);
                    more(24);
                    document.querySelector(".rp-main")?.scrollTo(0, 0);
                  }}
                />
              ),
          )}
          {!visible.length && (
            <button className="rp-button" onClick={() => edit()}>
              {tr("Scegli scaffali", "Choose shelves")}
            </button>
          )}
        </>
      )}
      {external.length > 0 && !focus && (
        <section className="rp-shelf rp-stack">
          <button className="rp-row rp-title" onClick={imports}>
            {tr("Altre piattaforme", "Other platforms")} · {external.length}
            <ArrowRight />
          </button>
          <div className="rp-grid">
            {external.slice(0, 8).map((x) => (
              <button
                key={x.id}
                className="rp-panel rp-stack"
                onClick={() => (x.steamId && pinned.has(x.steamId) ? props.onGame(x.steamId) : imports())}
              >
                {x.name}
                <span className="rp-muted">{x.platform}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </Queue.Provider>
  );
}

function uniqueFirst(games: OwnedGame[], seen: Set<number>) {
  if (!games.slice(0, 5).some((g) => seen.has(g.appid))) return games;
  const fresh: OwnedGame[] = [],
    repeat: OwnedGame[] = [];
  for (const g of games) (seen.has(g.appid) ? repeat : fresh).push(g);
  return fresh.concat(repeat);
}
function Feature({
  game: g,
  it,
  demo,
  onPlay,
  onGame,
  index,
  total,
  move,
}: Props & { game: OwnedGame; index: number; total: number; move: (n: number) => void }) {
  const detail = useGameStore((s) => s.details[g.appid]);
  const custom = useCustomArtworkStore((s) => s.overrides[g.appid]?.headerUrl);
  const stats = useAchievementsStore((s) => s.summaries[g.appid]);
  const { ids, toggle } = useContext(Queue)!;
  const queued = ids.has(g.appid);
  const [failed, fail] = useState(false);
  const url =
    custom ||
    (demo
      ? detail?.capsule_image
      : "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/" + g.appid + "/library_hero.jpg");
  const tr = (i: string, e: string) => (it ? i : e);
  return (
    <section className="rp-feature">
      {url && !failed ? (
        <img className="rp-hero-img" alt="" src={url} onError={() => fail(true)} />
      ) : (
        <Cover id={g.appid} name={g.name} className="rp-hero-img" />
      )}
      <div className="rp-hero-text">
        <span className="rp-eyebrow">
          {g.playtime_forever ? tr("Riprendi da qui", "Jump back in") : tr("Da scoprire", "Discover")}
        </span>
        <button className="rp-game-title" onClick={() => onGame(g.appid)}>
          {g.name}
        </button>
        <div className="rp-row">
          <Clock size={17} />
          {hours(g, it)}
          {!!stats?.total && (
            <>
              <Trophy size={17} />
              {stats.achieved} / {stats.total}
            </>
          )}
          {detail?.genres[0] && <span>·　{detail.genres[0]}</span>}
        </div>
        <div className="rp-row rp-hero-actions">
          <button className="rp-action" onClick={() => (demo ? onGame(g.appid) : onPlay(g.appid))}>
            {demo ? <ArrowRight size={18} /> : <Play weight="fill" size={18} />}
            {demo ? tr("Apri scheda", "View game") : tr("Gioca", "Play")}
          </button>
          <button className="rp-button" aria-pressed={queued} onClick={() => toggle(g.appid)}>
            {queued ? <Check /> : <Plus />}
            {queued ? tr("In coda", "Queued") : tr("Aggiungi alla coda", "Queue")}
          </button>
        </div>
      </div>
      {total > 1 && (
        <div className="rp-dots">
          {Array.from({ length: total }, (_, i) => (
            <button
              key={i}
              aria-label={tr("Gioco ", "Game ") + (i + 1)}
              aria-pressed={i === index}
              onClick={() => move(i)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
function Shelf({ row, expand, ...props }: Props & { row: Row; expand: () => void }) {
  const rail = useRef<HTMLDivElement>(null);
  const [start, shift] = useState(0);
  const { games, name } = row;
  const { it } = props;
  const rotate = (direction: number) => {
    const el = rail.current!,
      tile = el.firstElementChild!;
    const step = Math.max(1, Math.round(el.clientWidth / tile.clientWidth));
    const next = start + direction * step;
    shift(next >= games.length ? 0 : next < 0 ? Math.floor((games.length - 1) / step) * step : next);
    el.scrollTo(0, 0);
  };
  const sub = start >= games.length ? 0 : start;
  return (
    <section className="rp-shelf">
      <div className="rp-row">
        <button className="rp-row rp-title" onClick={expand}>
          {name}
          <small className="rp-muted">{games.length}</small>
          <ArrowRight size={16} />
        </button>
        {games.length > 2 && (
          <div className="rp-row rp-end">
            <button aria-label={(it ? "Precedenti · " : "Previous · ") + name} onClick={() => rotate(-1)}>
              <CaretLeft size={18} />
            </button>
            <button aria-label={(it ? "Successivi · " : "Next · ") + name} onClick={() => rotate(1)}>
              <CaretRight size={18} />
            </button>
          </div>
        )}
      </div>
      <div ref={rail} className="rp-track">
        {games.slice(sub, sub + 6).map((g) => (
          <Tile key={g.appid} {...props} game={g} />
        ))}
      </div>
    </section>
  );
}
function Tile({ game: g, it, onGame }: StudioProps & { game: OwnedGame }) {
  const { ids, toggle } = useContext(Queue)!;
  const queued = ids.has(g.appid);
  const genre = useGameStore((s) => s.details[g.appid]?.genres[0]);
  return (
    <div className="rp-cell">
      <button className="rp-tile" onClick={() => onGame(g.appid)} title={g.name}>
        <Cover id={g.appid} name={g.name} />
        <b>{g.name}</b>
        <small>
          {g.playtime_forever ? hours(g, it) : it ? "Mai giocato" : "Unplayed"}
          {genre && "  ·  " + genre}
        </small>
      </button>
      <button
        className="rp-queue"
        aria-label={
          (queued ? (it ? "Rimuovi dalla coda" : "Unqueue") : it ? "Aggiungi alla coda" : "Queue") + " · " + g.name
        }
        aria-pressed={queued}
        onClick={() => toggle(g.appid)}
      >
        {queued ? <Check weight="bold" /> : <Plus weight="bold" />}
      </button>
    </div>
  );
}
