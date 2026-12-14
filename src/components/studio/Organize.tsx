import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CaretLeft, CaretRight, FirstAidKit, SlidersHorizontal, Stack,
} from "@phosphor-icons/react";
import type { OwnedGame, SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { useGameStore } from "../../stores/gameStore";
import { useTagsStore } from "../../stores/tagsStore";
import { defaults, editable, fields, filterSuggestions, inspectCollections, inspectTitles, suggest, type Weights } from "./arrange";
import { current, nameTaken, preview, stage, type Review } from "./arrangeChanges";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";
import { useLocal } from "./useLocal";
import "./organize.css";

type Translate = (en: string, it: string) => string;
interface Section {
  tr: Translate;
  collections: SteamCollection[];
  review: (change: Review["change"]) => void;
  onGame: StudioProps["onGame"];
  games: Record<number, OwnedGame>;
}

type OrganizeProps = StudioProps & { initialDoctor?: boolean };

export function Organize(props: OrganizeProps) {
  return <Workspace key={props.account} {...props} />;
}

function Workspace({ it, account, onGame, demo, initialDoctor = false }: OrganizeProps) {
  const tr: Translate = (en, itText) => it ? itText : en;
  const [doctor, setDoctor] = useState(initialDoctor);
  const [pending, setPending] = useState<Review | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  const games = useGameStore(s => s.games);
  const all = useCategoryStore(s => s.collections);
  const collections = useMemo(() => all.filter(editable), [all]);

  function review(change: Review["change"]) {
    const next = preview(change);
    setError(!next);
    setPending(next);
  }
  function apply() {
    if (!pending) return;
    const after = stage(pending);
    setPending(null);
    setError(!after);
    if (after) setRevision(n => n + 1);
  }

  const section = { tr, collections, review, games, onGame };
  return <div className="rp-organize rp-stack">
    <div className="rp-row">
      <div className="rp-tabs">
        <button aria-pressed={!doctor} onClick={() => setDoctor(false)}>
          <Stack size={16} /> {tr("AutoCat from examples", "AutoCat da esempi")}
        </button>
        <button aria-pressed={doctor} onClick={() => setDoctor(true)}>
          <FirstAidKit size={16} /> Library Doctor
        </button>
      </div>
    </div>
    {error && <div role="alert">
      {tr("Check the collection and selection, then preview again.", "Controlla raccolta e selezione e riapri l’anteprima.")}
    </div>}
    {doctor ? <Doctor {...section} revision={revision} /> :
      <AutoCat {...section} account={account} revision={revision} />}
    {pending && <Confirm pending={pending} demo={demo} tr={tr} games={games} cancel={() => setPending(null)} apply={apply} />}
  </div>;
}

function Confirm({ pending, demo, tr, games, cancel, apply }: {
  pending: Review; demo: boolean; tr: Translate; games: Section["games"]; cancel: () => void; apply: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const { change, ids, operation } = pending;
  const saved = useCategoryStore(s => s._saved);
  const stale = saved !== operation.saved || !current(operation);
  const deleting = change.kind === "deleteEmpty";
  const name = deleting ? "" : change.kind === "create" ? change.name.trim() : change.target.name;
  const title = {
    add: tr("Add to", "Aggiungi a"),
    remove: tr("Remove from", "Rimuovi da"),
    merge: tr("Merge into", "Unisci in"),
    deleteEmpty: tr("Delete empty collections", "Elimina raccolte vuote"),
    create: tr("Create collection", "Crea raccolta"),
  }[change.kind];
  return <dialog ref={ref} aria-labelledby="arrange-confirm" className="org-confirm" onKeyDown={e => e.stopPropagation()} onCancel={cancel}>
    <div className="rp-stack">
      <h3 id="arrange-confirm" className="rp-title">{title} {name}</h3>
      {(change.kind === "add" || change.kind === "remove") &&
        operation.collections.some(c => c !== change.target && c.name === name) &&
        <span className="rp-muted">{change.target.id}</span>}
      {change.kind === "merge" && <p>
        {tr("Collection to delete", "Raccolta da eliminare")} · <strong>{change.source.name}</strong> · {change.source.id}
        <br />{tr("Games kept in", "Giochi conservati in")} {name} · {change.target.id}
      </p>}
      <strong>{deleting ? change.targets.length : ids.length} {deleting ? tr("collections", "raccolte") :
        change.kind === "remove" ? tr("games to remove from this collection only", "giochi da rimuovere solo da questa raccolta") :
        tr("games to add", "giochi da aggiungere")}</strong>
      <Page count={deleting ? change.targets.length : ids.length} tr={tr}>
        {(start, end) => <ul className="org-summary">
          {deleting ? change.targets.slice(start, end).map(c => <li key={c.key}>{c.name} · {c.id}</li>) :
            ids.slice(start, end).map(id => <li key={id}>{games[id]?.name} <span className="rp-muted">#{id}</span></li>)}
        </ul>}
      </Page>
      <p className="rp-muted">{demo ? tr("Only the demo library will change.", "Le modifiche riguardano solo la libreria demo.") :
        tr("Changes stay in the draft until you save to Steam.", "Le modifiche restano in bozza finché non salvi su Steam.")}</p>
      {stale && <p role="alert">{tr("Your collections changed. Preview again.", "Le raccolte sono cambiate. Riapri l’anteprima.")}</p>}
      <div className="rp-row">
        <button className="rp-button" onClick={cancel}>{tr("Cancel", "Annulla")}</button>
        <button className="rp-action rp-end" disabled={stale} onClick={apply}>{tr("Stage changes", "Applica alla bozza")}</button>
      </div>
    </div>
  </dialog>;
}

const pageSize = 20;
function Page({ count, tr, children }: {
  count: number; tr: Translate; children: (start: number, end: number) => ReactNode;
}) {
  const [index, setIndex] = useState(0);
  const last = Math.max(0, Math.ceil(count / pageSize) - 1);
  const page = Math.min(index, last);
  const start = page * pageSize;
  const end = Math.min(count, start + pageSize);
  return <>
    {last > 0 && <div className="rp-row">
      <button className="rp-button" aria-label={tr("Previous page", "Pagina precedente")} disabled={!page} onClick={() => setIndex(page - 1)}><CaretLeft /></button>
      <span aria-live="polite">{start + 1}–{end} / {count}</span>
      <button className="rp-button" aria-label={tr("Next page", "Pagina successiva")} disabled={page === last} onClick={() => setIndex(page + 1)}><CaretRight /></button>
    </div>}
    {children(start, end)}
  </>;
}

function useSelection<T>() {
  const [selected, set] = useState(new Set<T>());
  const toggle = (id: T) => set(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  return { selected, toggle, clear: () => set(new Set<T>()), select: (ids: T[]) => set(new Set(ids)) };
}

function GameRow({ game, onGame, checked, toggle, children, note }: {
  game: OwnedGame; onGame: Section["onGame"]; checked: boolean; toggle: () => void;
  children?: ReactNode; note?: ReactNode;
}) {
  const { appid: id, name } = game;
  return <div className="rp-row org-game">
    <input type="checkbox" aria-label={name + " #" + id} checked={checked} onChange={toggle} />
    <button className="org-open" onClick={() => onGame(id)}>
      <span className="org-cover" aria-hidden="true"><Cover id={id} name={name} /></span>
      <span>{name} <span className="rp-muted">#{id}</span>
        {note && <span className="rp-muted org-note">{note}</span>}
      </span>
    </button>
    {children}
  </div>;
}

function CollectionOptions({ choices }: { choices: SteamCollection[] }) {
  const counts = new Map<string, number>();
  for (const c of choices) counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  return choices.map(c => <option key={c.key} value={c.key}>
    {c.name} ({c.added.length}){counts.get(c.name)! > 1 ? " · " + c.id : ""}
  </option>);
}

function AutoCat(props: Section & { account: string; revision: number }) {
  const { tr, collections, account } = props;
  const [source, setSource] = useLocal(account, "arrange-source", "");
  const choices = collections.filter(c => c.added.length);
  const target = choices.find(c => c.key === source) ?? choices[0];
  if (!target) return <p className="rp-empty">
    {tr("Add games to a static collection first. You can create one in Library Doctor.", "Crea una raccolta statica con alcuni giochi. Puoi farlo in Library Doctor.")}
  </p>;
  return <section className="rp-stack">
    <label className="rp-row">{tr("Learn from", "Usa come esempio")}
      <select className="rp-field" value={target.key} onChange={e => setSource(e.target.value)}>
        <CollectionOptions choices={choices} />
      </select>
    </label>
    <Suggestions {...props} key={target.key + ":" + props.revision} target={target} />
  </section>;
}

function Suggestions({ tr, target, account, games, onGame, review }: Section & { account: string; target: SteamCollection }) {
  const details = useGameStore(s => s.details);
  const localTags = useTagsStore(s => s.tags);
  const [rule, setRule] = useLocal(account, "arrange-rule-" + target.key, { ...defaults, minimum: 25 });
  const [excluded, setExcluded] = useLocal<number[]>(account, "arrange-exclude-" + target.key, []);
  const [showExcluded, setShowExcluded] = useState(false);
  const { selected, toggle, clear, select } = useSelection<number>();
  const { tags, genres, developers, categories, minimum } = rule;
  const { suggestions, examples } = useMemo(() =>
    suggest(games, details, localTags, target, { tags, genres, developers, categories }),
    [games, details, localTags, target, tags, genres, developers, categories]);
  const matches = filterSuggestions(suggestions, minimum, excluded);
  const picked = matches.filter(s => selected.has(s.id)).map(s => s.id);
  const labels: Record<keyof Weights, string> = {
    tags: tr("Tags", "Etichette"), genres: tr("Genres", "Generi"),
    developers: tr("Developers", "Sviluppatori"), categories: tr("Features", "Funzionalità"),
  };
  function exclude(id: number) {
    if (selected.has(id)) toggle(id);
    setExcluded(prev => [...new Set([...prev, id])]);
  }
  function restore(id: number) {
    setExcluded(prev => prev.filter(value => value !== id));
    if (excluded.length === 1) setShowExcluded(false);
  }

  return <>
    <div className="rp-panel rp-stack">
      <div className="rp-row">
        <label className="rp-row">{tr("Minimum score", "Punteggio minimo")}
          <input type="range" min={1} max={100} value={minimum}
            onChange={e => { setRule({ ...rule, minimum: e.target.valueAsNumber }); clear(); }} />
          <output>{minimum}%</output>
        </label>
        <span className="rp-muted rp-end">{examples} / {target.added.length} {tr("examples with data", "esempi con dati")}</span>
      </div>
      <details>
        <summary><SlidersHorizontal size={16} /> {tr("Weights for this collection", "Pesi per questa raccolta")}</summary>
        <div className="org-weights">
          {fields.map(field => <label key={field}>{labels[field]} · {rule[field]}
            <input type="range" min="0" max="5" value={rule[field]} onChange={e => {
              setRule({ ...rule, [field]: e.target.valueAsNumber });
              clear();
            }} />
          </label>)}
        </div>
        <p className="rp-muted">
          {tr("Weights and exclusions are saved locally for this collection.", "Pesi ed esclusioni si salvano in locale per questa raccolta.")}{" "}
          {tr("Each field uses the most frequent match among the examples. Set its weight to 0 to ignore it.",
            "Per ogni campo conta la corrispondenza più frequente tra gli esempi. Imposta il peso a 0 per ignorarlo.")}
        </p>
        <button className="rp-button" onClick={() => { setRule({ ...defaults, minimum: 25 }); clear(); }}>
          {tr("Reset weights and score", "Ripristina pesi e punteggio")}
        </button>
      </details>
    </div>
    <div className="rp-row">
      <strong>{tr("Suggestions", "Suggerimenti")} · {matches.length}</strong>
      <button className="rp-button" aria-pressed={showExcluded} disabled={!excluded.length && !showExcluded}
        onClick={() => setShowExcluded(!showExcluded)}>
        {showExcluded ? tr("Back to suggestions", "Torna ai suggerimenti") : tr("Excluded", "Esclusi") + " · " + excluded.length}
      </button>
      {!showExcluded && matches.length > 0 && <>
        <button className="rp-button rp-end" onClick={() => picked.length ? clear() : select(matches.map(s => s.id))}>
          {picked.length ? tr("Clear selection", "Deseleziona") : tr("Select all", "Seleziona tutti")}
        </button>
        <button className="rp-action" disabled={!picked.length} onClick={() => review({ kind: "add", target, ids: picked })}>
          {tr("Preview", "Anteprima")} ({picked.length})
        </button>
      </>}
    </div>
    {showExcluded ? <Page tr={tr} count={excluded.length}>
      {(start, end) => <div className="rp-list">{excluded.slice(start, end).map(id =>
        <div key={id} className="rp-row">
          {games[id]?.name} #{id}
          <button className="rp-button rp-end" onClick={() => restore(id)}>{tr("Restore", "Ripristina")}</button>
        </div>)}</div>}
    </Page> : matches.length ? <Page tr={tr} count={matches.length} key={minimum}>
      {(start, end) => <div className="rp-list">{matches.slice(start, end).map(s =>
        <GameRow key={s.id} game={games[s.id]} onGame={onGame} checked={selected.has(s.id)} toggle={() => toggle(s.id)}
          note={s.matches.map(m => labels[m.field] + " · " + m.label + " (" + m.hits + "/" + examples + ")").join("  /  ")}>
          <strong>{s.score}%</strong>
          <button className="rp-button" onClick={() => exclude(s.id)}>{tr("Exclude", "Escludi")}</button>
        </GameRow>)}</div>}
    </Page> : <p className="rp-empty">
      {!examples ? tr("Enable a weight or choose examples with cached tags or details.", "Attiva un peso o scegli esempi con etichette o dettagli disponibili.") :
        tr("No matches. Lower the minimum score or try another collection.", "Nessuna corrispondenza. Abbassa il punteggio minimo o cambia raccolta.")}
    </p>}
  </>;
}

type Issue = "duplicates" | "similar" | "tools" | "empty" | "unassigned";

function Doctor(props: Section & { revision: number }) {
  const { games, collections, tr, review, revision } = props;
  const { duplicates, tools } = useMemo(() => inspectTitles(Object.values(games)), [games]);
  const { similar, empty, categorized } = useMemo(() => inspectCollections(collections), [collections]);
  const unassigned = useMemo(() => Object.values(games).filter(g => !categorized.has(g.appid)).map(g => g.appid), [games, categorized]);
  const issues = { duplicates, similar, tools, empty, unassigned };
  const labels: Record<Issue, string> = {
    duplicates: tr("Possible duplicates", "Possibili duplicati"),
    similar: tr("Similar collections", "Raccolte simili"),
    tools: tr("Tools & extras", "Strumenti ed extra"),
    empty: tr("Empty collections", "Raccolte vuote"),
    unassigned: tr("Uncategorized", "Senza raccolta"),
  };
  const keys = Object.keys(issues) as Issue[];
  const [issue, setIssue] = useState<Issue>(() => keys.find(k => issues[k].length) ?? "duplicates");
  const count = issues[issue].length;

  return <section className="org-doctor">
    <div className="org-issues">
      {keys.map(k => <button key={k} className="rp-button" aria-pressed={issue === k} onClick={() => setIssue(k)}>
        {labels[k]} <span className="rp-end">{issues[k].length}</span>
      </button>)}
    </div>
    <div className="rp-stack">
      {!count ? <p className="rp-empty">{tr("No issues in this group.", "Nessun problema in questo gruppo.")}</p> :
        issue === "empty" ? <EmptyCollections tr={tr} empty={empty} review={review} key={revision} /> :
        issue === "similar" ? <>
          <p className="rp-muted">
            {tr("At least 80% of the games are shared. Choose which collection to keep before merging.",
              "Almeno l’80% dei giochi è in comune. Scegli quale raccolta tenere prima di unirle.")}
          </p>
          <Page count={count} tr={tr}>{(start, end) => <div className="rp-list">
            {similar.slice(start, end).map(({ a, b, common, union }) =>
              <div className="org-pair" key={JSON.stringify([a.key, b.key])}>
                <strong>{common} / {union} {tr("shared", "in comune")} · {Math.round(100 * common / union)}%</strong>
                {[a, b].map(target => <div className="rp-row" key={target.key}>
                  <span>{target.name} ({target.added.length}) {a.name === b.name && <span className="rp-muted">{target.id}</span>}</span>
                  <button className="rp-button rp-end" onClick={() => review({ kind: "merge", target, source: target === a ? b : a })}>
                    {tr("Keep and preview", "Tieni e verifica")}
                  </button>
                </div>)}
              </div>)}
          </div>}</Page>
        </> : <Assign {...props} key={issue + revision} ids={issues[issue]} issue={issue} />}
    </div>
  </section>;
}

function EmptyCollections({ tr, empty, review }: Pick<Section, "tr" | "review"> & { empty: SteamCollection[] }) {
  const { selected, toggle, clear, select } = useSelection<string>();
  const targets = empty.filter(c => selected.has(c.key));
  return <>
    <div className="rp-row">
      <button className="rp-button" onClick={() => targets.length ? clear() : select(empty.map(c => c.key))}>
        {targets.length ? tr("Clear selection", "Deseleziona") : tr("Select all", "Seleziona tutte")}
      </button>
      <button className="rp-action rp-end" disabled={!targets.length} onClick={() => review({ kind: "deleteEmpty", targets })}>
        {tr("Preview deletion", "Anteprima eliminazione")} ({targets.length})
      </button>
    </div>
    <Page tr={tr} count={empty.length}>{(start, end) => <div className="rp-list">
      {empty.slice(start, end).map(c => <label key={c.key} className="rp-row">
        <input type="checkbox" checked={selected.has(c.key)} onChange={() => toggle(c.key)} />
        {c.name} <span className="rp-muted">{c.id}</span>
      </label>)}
    </div>}</Page>
  </>;
}

function Assign({ issue, ids, games, collections, tr, onGame, review }: Section & {
  issue: "duplicates" | "tools" | "unassigned"; ids: number[];
}) {
  const [mode, setMode] = useState<"create" | "add" | "remove">("create");
  const [name, setName] = useState(issue === "duplicates" ? tr("Other editions", "Altre edizioni") :
    issue === "tools" ? tr("Tools and extras", "Strumenti ed extra") : "");
  const [key, setKey] = useState("");
  const [query, setQuery] = useState("");
  const { selected, toggle, clear, select } = useSelection<number>();
  const target = collections.find(c => c.key === key) ?? collections[0];
  const names = useCategoryStore(s => s.collections);
  const conflict = mode === "create" && nameTaken(names, name);
  const members = useMemo(() => new Set(target?.added), [target]);
  const locale = tr("en", "it");
  const eligible = useMemo(() => {
    const term = query.trim().toLocaleLowerCase(locale);
    return ids.filter(id => (mode === "create" || members.has(id) === (mode === "remove")) &&
      (!term || games[id].name.toLocaleLowerCase(locale).includes(term) || String(id).includes(term)));
  }, [ids, games, mode, members, query, locale]);
  const picked = eligible.filter(id => selected.has(id));
  const ready = picked.length && (mode === "create" ? name.trim() && !conflict : target);
  return <>
    {issue !== "unassigned" && <p className="rp-muted">
      {issue === "duplicates" ?
        tr("These titles may be different editions. Compare their AppIDs and playtime before choosing.",
          "Potrebbero essere edizioni diverse. Confronta gli AppID e le ore di gioco prima di scegliere.") :
        tr("These names suggest tools, demos or extras. You can group them in a separate collection.",
          "I nomi indicano possibili strumenti, demo o extra. Puoi riunirli in una raccolta separata.")}
    </p>}
    <div className="rp-row">
      <label>{tr("Action", "Azione")}
        <select className="rp-field" value={mode} onChange={e => { setMode(e.target.value as typeof mode); clear(); }}>
          <option value="create">{tr("Create collection", "Crea raccolta")}</option>
          {!!collections.length && <option value="add">{tr("Add to", "Aggiungi a")}</option>}
          {!!collections.length && issue !== "unassigned" && <option value="remove">{tr("Remove from", "Rimuovi da")}</option>}
        </select>
      </label>
      {mode === "create" ? <label className="org-grow">{tr("Name", "Nome")}
        <input className="rp-field" value={name} onChange={e => setName(e.target.value)} />
      </label> : <label className="org-grow">{tr("Collection", "Raccolta")}
        <select className="rp-field" value={target?.key ?? ""} onChange={e => { setKey(e.target.value); clear(); }}>
          <CollectionOptions choices={collections} />
        </select>
      </label>}
    </div>
    {conflict && <p role="alert">{tr("That name is taken. Choose Add to or use a new name.", "Nome già in uso. Scegli Aggiungi a o cambia nome.")}</p>}
    <div className="rp-row">
      <label className="rp-row org-grow">{tr("Search", "Cerca")}
        <input className="rp-field" type="search" value={query} onChange={e => { setQuery(e.target.value); clear(); }} />
      </label>
      <button className="rp-button" disabled={!eligible.length} onClick={() => picked.length ? clear() : select(eligible)}>
        {picked.length ? tr("Clear selection", "Deseleziona") : tr("Select all", "Seleziona tutti") + " (" + eligible.length + ")"}
      </button>
      <button className="rp-action" disabled={!ready} onClick={() => review(mode === "create" ?
        { kind: "create", name, ids: picked } : { kind: mode, target, ids: picked })}>
        {tr("Preview", "Anteprima")} ({picked.length})
      </button>
    </div>
    {!eligible.length && <p className="rp-empty">{tr("No games match this action and search.", "Nessun gioco per questa azione e ricerca.")}</p>}
    <Page key={JSON.stringify([query, mode, key])} tr={tr} count={eligible.length}>
      {(start, end) => <div className="rp-list">
        {eligible.slice(start, end).map(id => <GameRow key={id} game={games[id]} onGame={onGame}
          checked={selected.has(id)} toggle={() => toggle(id)}>
          <span className="rp-muted">{(Math.round(games[id].playtime_forever / 6) / 10).toLocaleString(locale)} h</span>
        </GameRow>)}
      </div>}
    </Page>
  </>;
}
