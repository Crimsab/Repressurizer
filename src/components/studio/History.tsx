import { useMemo, useState, useSyncExternalStore } from "react";
import { onRuntimeInvalidated, runtimeGeneration } from "../../lib/runtimeGeneration";
import { useCollectionTimeMachineStore } from "../../stores/collectionTimeMachineStore";
import { useDiaryStore } from "../../stores/diaryStore";
import { useGameStore } from "../../stores/gameStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { collectionOptions, diaryOptions, localChange, timelinePairs, type LocalKey, type RestoreOption, type Undo } from "./historyRestore";
import { dayKey } from "./progressModel";
import { useLocalSnapshot } from "./useLocal";
import type { StudioProps } from "./types";
import "./history.css";

type Source = "collections" | "diary" | "local";
interface Entry {
  id: string;
  source: Source;
  at: number;
  title: string;
  text: string;
  game?: number;
  options?: () => RestoreOption[];
}
const translate = (it: boolean) => (en: string, italian: string) => it ? italian : en;
const locale = (it: boolean) => it ? "it-IT" : "en-US";

function useEntries({ account, it }: StudioProps) {
  const games = useGameStore(s => s.games);
  const path = useSettingsStore(s => s.steamPath);
  const active = useSettingsStore(s => s.steamId64 || s.steamId3 || "local");
  const events = useCollectionTimeMachineStore(s => s.events);
  const snapshots = useCollectionTimeMachineStore(s => s.snapshots);
  const revisions = useDiaryStore(s => s.revisions);
  const pages = useDiaryStore(s => s.pages);
  const statuses = useDiaryStore(s => s.statusEvents);
  const journal = useDiaryStore(s => s.journal);
  const agenda = useLocalSnapshot(account, "agenda").raw;
  const challenges = useLocalSnapshot(account, "challenges").raw;
  const queue = useLocalSnapshot(account, "queue").raw;
  const external = useLocalSnapshot(account, "external-library").raw;
  return useMemo(() => {
    const rows: Entry[] = [];
    if (account !== active) return rows;
    const tr = translate(it);
    const name = (id: number) => games[id]?.name || "App " + id;
    const origin = {
      steam: "Steam", autocat: "AutoCat", import: tr("Import", "Importazione"), sync: tr("Sync", "Sincronizzazione"),
      restore: tr("Restore", "Ripristino"), manual: tr("Manual change", "Modifica manuale"),
    };
    for (const pair of timelinePairs(account, path, events, snapshots)) {
      const { id, occurredAt, diff, origin: kind } = pair.event;
      const stats = [
        [diff.created, tr("Created", "Create")], [diff.deleted, tr("Deleted", "Eliminate")],
        [diff.renamed, tr("Renamed", "Rinominate")], [diff.gamesAdded, tr("Games added", "Giochi aggiunti")],
        [diff.gamesRemoved, tr("Games removed", "Giochi rimossi")], [diff.colors, tr("Colors", "Colori")],
        [diff.reordered, tr("Reordered", "Riordinate")],
      ].filter(([value]) => value).map(([n, label]) => label + " " + n).join(", ");
      rows.push({ id: "c:" + id, source: "collections", at: occurredAt, title: origin[kind],
        text: stats || tr("Collection update", "Aggiornamento raccolte"), options: () => collectionOptions(pair, name, it) });
    }
    const pageNames = new Map(pages.map(page => [page.id, page.title]));
    for (const revision of revisions) {
      const game = revision.appId;
      const title = game ? name(game) : pageNames.get(revision.targetId) || revision.title || tr("Page", "Pagina");
      rows.push({ id: "r:" + revision.id, source: "diary", at: revision.createdAt, game,
        title: (game ? tr("Note", "Nota") : tr("Page", "Pagina")) + " / " + title,
        text: revision.markdown, options: () => diaryOptions(account, revision, it) });
    }
    const statusNames = new Map(Object.entries({
      backlog: "Backlog", playing: tr("Playing", "In corso"), abandoned: tr("Abandoned", "Abbandonato"),
      finished: tr("Finished", "Finito"), beaten: tr("Beaten", "Finito"), completed: tr("Completed", "Completato"),
      archived: tr("Archived", "Archiviato"), none: tr("No status", "Senza stato"),
    }));
    for (const e of statuses) rows.push({ id: "s:" + e.id, source: "diary", at: e.at, game: e.appId,
      title: name(e.appId), text: statusNames.get(e.status) ?? e.status });
    for (const [id, notes] of Object.entries(journal)) {
      for (const note of notes) rows.push({ id: "j:" + id + ":" + note.id, source: "diary", game: Number(id),
        at: note.updatedAt ?? note.createdAt, title: tr("Journal", "Diario") + " / " + name(Number(id)), text: note.body });
    }
    function local(key: LocalKey, raw: string | null, title: string) {
      const change = localChange(account, key, raw, title, name, it);
      if (change) rows.push({ id: "l:" + key, source: "local", at: change.at, title,
        text: tr("Previous version", "Versione precedente"), options: () => [change.option] });
    }
    local("agenda", agenda, tr("Calendar", "Calendario"));
    local("challenges", challenges, tr("Backlog challenges", "Sfide backlog"));
    local("queue", queue, tr("Play queue", "Coda di gioco"));
    local("external-library", external, tr("Imported games", "Giochi importati"));
    return rows.sort((a, b) => b.at - a.at);
  }, [account, active, it, games, path, events, snapshots, revisions, pages, statuses, journal, agenda, challenges, queue, external]);
}

export function History(props: StudioProps) {
  const generation = useSyncExternalStore(onRuntimeInvalidated, runtimeGeneration, runtimeGeneration);
  return <Timeline key={JSON.stringify([props.account, generation, props.it])} {...props} />;
}

function Timeline(props: StudioProps) {
  const { it, onGame, demo } = props;
  const tr = translate(it);
  const entries = useEntries(props);
  const games = useGameStore(s => s.games);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("");
  const [limit, setLimit] = useState(50);
  const [review, setReview] = useState<{ entry: Entry; options: RestoreOption[]; index: number } | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const [message, setMessage] = useState("");
  const sources = { all: tr("All sources", "Tutte le fonti"), collections: "Time Machine", diary: tr("Diary", "Diario"), local: tr("Local", "Locale") };
  const date = useMemo(() => new Intl.DateTimeFormat(locale(it), { dateStyle: "medium", timeStyle: "short" }), [it]);
  const when = (at: number) => at > 0 && at <= 8.64e15 ? date.format(at) : tr("Date unknown", "Data sconosciuta");
  const term = query.trim().toLocaleLowerCase(locale(it));
  const results = useMemo(() => entries.filter(row => (filter === "all" || row.source === filter) &&
    (!day || (row.at > 0 && dayKey(new Date(row.at)) === day)) &&
    (!term || [row.title, row.text].some(text => text.toLocaleLowerCase(locale(it)).includes(term)))),
    [filter, entries, term, it, day]);
  const entry = review?.entry;
  const choice = review?.options[review.index];
  const failed = tr("Couldn’t apply the change. Check the latest version and local storage.", "Modifica non riuscita. Controlla la versione attuale e lo spazio disponibile.");
  function reset() {
    setReview(null);
    setLimit(50);
  }
  return <div className="rp-stack rp-history">
    <div className="rp-row">
      <label>{tr("Source", "Fonte")}
        <select className="rp-field" value={filter} onChange={e => { setFilter(e.target.value); reset(); }}>
          {Object.entries(sources).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
      <label>{tr("Date", "Data")}
        <input type="date" className="rp-field" value={day} onChange={e => { setDay(e.target.value); reset(); }} />
      </label>
      <label className="rp-grow">{tr("Search history", "Cerca nello storico")}
        <input type="search" className="rp-field" value={query} onChange={e => { setQuery(e.target.value); reset(); }} />
      </label>
      <span className="rp-muted">{tr("Results", "Risultati")} {results.length.toLocaleString(locale(it))}</span>
    </div>
    {(undo || message) && <div className="rp-row">
      <span role="status">{message}</span>
      {undo && <button className="rp-button rp-end" onClick={() => {
        setMessage(undo() ? tr("Restore undone.", "Ripristino annullato.") : failed);
        setUndo(null);
        setReview(null);
      }}>{tr("Undo restore", "Annulla ripristino")}</button>}
    </div>}
    {!results.length && <p className="rp-empty">{entries.length ? tr("No matching changes.", "Nessuna modifica corrispondente.") :
      tr("No changes recorded for this account.", "Nessuna modifica registrata per questo account.")}</p>}
    {!!results.length && <div className="rp-history-body">
      <div className="rp-list rp-history-feed">
        {results.slice(0, limit).map(row => <button key={row.id} className="rp-row" aria-pressed={entry?.id === row.id}
          onClick={() => { setReview({ entry: row, options: row.options?.() ?? [], index: 0 }); setMessage(""); }}>
          <span className="rp-muted">{sources[row.source]}</span><span className="rp-end rp-muted">{when(row.at)}</span>
          <strong>{row.title}</strong>
          {row.text && <span className="rp-history-excerpt">{row.text.slice(0, 100)}</span>}
        </button>)}
        {limit < results.length && <button className="rp-button" onClick={() => setLimit(limit + 50)}>
          {tr("Show more changes", "Mostra altre modifiche")}</button>}
      </div>
      {review && entry ? <section className="rp-panel rp-stack" aria-live="polite">
        <div className="rp-row">
          <h3 className="rp-title">{entry.title}</h3>
          {entry.game && games[entry.game] && <button className="rp-button rp-end" onClick={() => onGame(entry.game!)}>
            {tr("Open game", "Apri gioco")}</button>}
        </div>
        <span className="rp-muted">{sources[entry.source]} / {when(entry.at)}</span>
        {entry.text && (!choice || entry.source === "collections") && <div className="rp-history-text">{entry.text}</div>}
        {choice ? <>
          <label>{tr("Restore preview", "Anteprima ripristino")}
            <select className="rp-field" value={review.index} onChange={e => setReview({ ...review, index: Number(e.target.value) })}>
              {review.options.map((o, index) => <option key={index} value={index}>{o.label}</option>)}
            </select>
          </label>
          <div className="rp-history-preview">
            {[choice.from, choice.to].map((value, i) => <div key={i}>
              <strong>{i ? tr("After restore", "Dopo il ripristino") : tr("Current", "Attuale")}</strong>
              <div className="rp-history-text">{value || tr("Empty", "Vuoto")}</div>
            </div>)}
          </div>
          {entry.source === "collections" && <p className="rp-muted">{tr("Only the local draft changes. Steam stays unchanged.", "Cambia solo la bozza locale. Steam resta invariato.")}</p>}
          <div className="rp-row">
            <button className="rp-button" onClick={() => setReview(null)}>{tr("Cancel", "Annulla")}</button>
            <button className="rp-action rp-end" disabled={demo} onClick={() => {
              const reverse = choice.apply();
              if (reverse) setUndo(() => reverse);
              setMessage(reverse ? tr("Local version restored.", "Versione locale ripristinata.") : failed);
              setReview(null);
            }}>{tr("Restore locally", "Ripristina in locale")}</button>
          </div>
        </> : <p className="rp-muted">{entry.options ?
          tr("No changes can be safely restored from this version.", "Nessuna modifica ripristinabile in sicurezza da questa versione.") :
          tr("No earlier version was saved.", "Nessuna versione precedente salvata.")}</p>}
      </section> : <p className="rp-empty">{tr("Select a change to compare versions.", "Seleziona una modifica per confrontare le versioni.")}</p>}
    </div>}
  </div>;
}
