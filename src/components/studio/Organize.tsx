import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CaretLeft, CaretRight, FirstAidKit, SlidersHorizontal, Stack,
} from "@phosphor-icons/react";
import { captureCollectionOperation, type CollectionOperation } from "../../lib/collectionOperations";
import type { OwnedGame, SteamCollection } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { useFamilyStore } from "../../stores/familyStore";
import { useGameStore } from "../../stores/gameStore";
import { useTagsStore } from "../../stores/tagsStore";
import {
  breakdown, confidence, editable, fields, filterSuggestions, inspectCollections, inspectTitles, noFeedback, suggest,
  type Feedback, type Suggestion, type Weights,
} from "./arrange";
import {
  assignments, cleanFeedback, cleanRule, correct, defaultRule, readRule, simulate, type Proposal,
} from "./arrangeRules";
import { current, nameTaken, preview, stage, type Review } from "./arrangeChanges";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";
import { localKey, useLocal } from "./useLocal";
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
    {doctor ? <Doctor {...section} account={account} demo={demo} revision={revision} /> :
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
  const batch = change.kind === "rules";
  const name = deleting || batch ? "" : change.kind === "create" ? change.name.trim() : change.target.name;
  const destinations = useMemo(() => {
    const map = new Map<number, SteamCollection[]>();
    if (change.kind === "rules") for (const { target, ids } of change.additions) {
      for (const id of ids) {
        const list = map.get(id) ?? [];
        list.push(target);
        map.set(id, list);
      }
    }
    return map;
  }, [change]);
  const title = {
    rules: tr("Review assignments", "Verifica assegnazioni"),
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
      <strong>{deleting ? tr("Collections", "Raccolte") :
        change.kind === "remove" ? tr("Titles to remove from this collection only", "Titoli da rimuovere solo da questa raccolta") :
        tr("Titles to add", "Titoli da aggiungere")} · {deleting ? change.targets.length : ids.length}</strong>
      {batch && <span>{tr("Collections", "Raccolte")} · {change.additions.length}</span>}
      <Page count={deleting ? change.targets.length : ids.length} tr={tr}>
        {(start, end) => <ul className="org-summary">
          {deleting ? change.targets.slice(start, end).map(c => <li key={c.key}>{c.name} · {c.id}</li>) :
            ids.slice(start, end).map(id => <li key={id}>{games[id]?.name} <span className="rp-muted">#{id}</span>
              {destinations.get(id)?.map(c => <div key={c.key}>{c.name} <span className="rp-muted">{c.id}</span></div>)}
            </li>)}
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

function GameRow({ game, onGame, checked, toggle, children, note, disabled }: {
  game: OwnedGame; onGame: Section["onGame"]; checked: boolean; toggle: () => void;
  children?: ReactNode; note?: ReactNode; disabled?: boolean;
}) {
  const { appid: id, name } = game;
  return <div className="rp-row org-game">
    <input type="checkbox" aria-label={name + " #" + id} checked={checked} disabled={disabled} onChange={toggle} />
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
  const [comparing, setComparing] = useState(false);
  const choices = collections.filter(c => c.added.length);
  const target = choices.find(c => c.key === source) ?? choices[0];
  if (!target) return <p className="rp-empty">
    {tr("Add games to a static collection first. You can create one in Library Doctor.", "Crea una raccolta statica con alcuni giochi. Puoi farlo in Library Doctor.")}
  </p>;
  return <section className="rp-stack">
    <div className="rp-row">
      {!comparing && <label className="rp-row org-grow">{tr("Learn from", "Raccolta di esempio")}
        <select className="rp-field" value={target.key} onChange={e => setSource(e.target.value)}>
          <CollectionOptions choices={choices} />
        </select>
      </label>}
      {comparing && <strong>{tr("Collection rules", "Regole delle raccolte")}</strong>}
      {(comparing || choices.length > 1) && <button className="rp-button rp-end" onClick={() => setComparing(!comparing)}>
        {comparing ? tr("Back to examples", "Torna agli esempi") : tr("Simulate rules", "Simula regole")}
      </button>}
    </div>
    {comparing ? <Simulation {...props} choices={choices} target={target} key={props.revision} /> :
      <Suggestions {...props} key={target.key + ":" + props.revision} target={target} />}
  </section>;
}

function fieldNames(tr: Translate): Record<keyof Weights, string> {
  return {
    tags: tr("Tag", "Etichetta"), genres: tr("Genre", "Genere"),
    developers: tr("Developer", "Sviluppatore"), categories: tr("Feature", "Funzionalità"),
  };
}

function reason(s: Suggestion, examples: number, weights: Weights, tr: Translate) {
  const labels = fieldNames(tr);
  return breakdown(s, examples, weights).map(m => {
    const text = tr(
      `${labels[m.field]} “${m.label}” matches ${m.hits} of ${examples} examples`,
      `${labels[m.field]} “${m.label}” in ${m.hits} su ${examples} esempi`,
    );
    const penalty = m.rejected ? tr(`, also in ${m.rejected} excluded`, `, anche in ${m.rejected} esclusi`) : "";
    return <span className="org-reason" key={m.field}>{text}{penalty} <b>+{m.points}</b></span>;
  });
}

function scoreLabel(s: Suggestion, examples: number, tr: Translate) {
  if (s.confirmed) return tr("Your example", "Esempio scelto");
  const level = {
    high: tr("High", "Alta"), medium: tr("Medium", "Media"), low: tr("Low", "Bassa"),
  }[confidence(s.score, examples)];
  return tr(`${s.score}/100 · ${level} confidence`, `${s.score}/100 · ${level} affidabilità`);
}

function Suggestions({ tr, target, account, games, onGame, review }: Section & { account: string; target: SteamCollection }) {
  const details = useGameStore(s => s.details);
  const localTags = useTagsStore(s => s.tags);
  const [rawRule, setRule] = useLocal(account, "arrange-rule-" + target.key, defaultRule);
  const rule = cleanRule(rawRule);
  const [legacy] = useLocal<number[]>(account, "arrange-exclude-" + target.key, []);
  const [rawFeedback, setFeedback, undo] = useLocal<Feedback>(account, "arrange-feedback-" + target.key,
    { positive: [], excluded: legacy });
  const feedback = useMemo(() => cleanFeedback(rawFeedback), [rawFeedback]);
  const { positive, excluded } = feedback;
  const [showFeedback, setShowFeedback] = useState(false);
  const { selected, toggle, clear, select } = useSelection<number>();
  const { tags, genres, developers, categories, minimum } = rule;
  const { suggestions, examples } = useMemo(() =>
    suggest(games, details, localTags, target, { tags, genres, developers, categories }, feedback),
    [games, details, localTags, target, tags, genres, developers, categories, feedback]);
  const matches = useMemo(() => filterSuggestions(suggestions, minimum, []), [suggestions, minimum]);
  const picked = matches.filter(s => selected.has(s.id)).map(s => s.id);
  const labels = fieldNames(tr);
  const corrections = [...positive, ...excluded];
  function update(next: Feedback) {
    clear();
    setFeedback(next);
    if (!next.excluded.length && !next.positive.length) setShowFeedback(false);
  }

  return <>
    <div className="rp-panel rp-stack">
      <div className="rp-row">
        <label className="rp-row">{tr("Minimum score", "Punteggio minimo")}
          <input type="range" min={1} max={100} value={minimum}
            onChange={e => { setRule({ ...rule, minimum: e.target.valueAsNumber }); clear(); }} />
          <output>{minimum}/100</output>
        </label>
        <span className="rp-muted rp-end">{tr("Examples with data", "Esempi con dati")} · {examples}</span>
      </div>
      <details>
        <summary><SlidersHorizontal size={16} /> {tr("Weights and confidence", "Pesi e affidabilità")}</summary>
        <div className="org-weights">
          {fields.map(field => <label key={field}>{labels[field]} · {rule[field]}
            <input type="range" min="0" max="5" value={rule[field]} onChange={e => {
              setRule({ ...rule, [field]: e.target.valueAsNumber });
              clear();
            }} />
          </label>)}
        </div>
        <p className="rp-muted">
          {tr("Each field uses its strongest match. The score is a weighted average out of 100. A weight of 0 ignores that field.",
            "Per ogni campo conta la corrispondenza più forte. Il punteggio è la media ponderata su 100. Il peso 0 esclude il campo.")}
          {" "}{tr("Medium confidence starts at 40. High requires 70 and at least two examples.",
            "L’affidabilità è media da 40 punti, alta da 70 con almeno due esempi.")}
        </p>
        <p className="rp-muted">{tr(
          "Your examples count at any cutoff. Excluded titles lower the score of shared traits. Corrections are local to this device and collection.",
          "Gli esempi scelti contano a ogni soglia. I titoli esclusi riducono il peso dei tratti comuni. Le correzioni valgono per questa raccolta su questo dispositivo."
        )}</p>
        <button className="rp-button" onClick={() => { setRule(defaultRule); clear(); }}>
          {tr("Reset weights and score", "Ripristina pesi e punteggio")}
        </button>
      </details>
    </div>
    <div className="rp-row">
      <strong>{tr("Suggestions", "Suggerimenti")} · {matches.length}</strong>
      <button className="rp-button" aria-pressed={showFeedback} disabled={!corrections.length && !showFeedback}
        onClick={() => setShowFeedback(!showFeedback)}>
        {showFeedback ? tr("Back to suggestions", "Torna ai suggerimenti") : tr("Corrections", "Correzioni") + " (" + corrections.length + ")"}
      </button>
      {undo && <button className="rp-button" onClick={() => { clear(); undo(); setShowFeedback(false); }}>
        {tr("Undo correction", "Annulla correzione")}
      </button>}
      {showFeedback && <button className="rp-button rp-end" onClick={() => update(noFeedback)}>
        {tr("Reset corrections", "Azzera correzioni")}
      </button>}
      {!showFeedback && matches.length > 0 && <>
        <button className="rp-button rp-end" onClick={() => picked.length ? clear() : select(matches.map(s => s.id))}>
          {picked.length ? tr("Clear selection", "Deseleziona") : tr("Select all", "Seleziona tutti")}
        </button>
        <button className="rp-action" disabled={!picked.length} onClick={() => review({ kind: "add", target, ids: picked })}>
          {tr("Preview", "Anteprima")} ({picked.length})
        </button>
      </>}
    </div>
    {showFeedback ? <Page tr={tr} count={corrections.length}>
      {(start, end) => <div className="rp-list">{corrections.slice(start, end).map((id, i) =>
        <div key={id} className="rp-row">
          {games[id]?.name} #{id}
          <span className="rp-muted">{start + i < positive.length ? tr("Your example", "Esempio scelto") : tr("Excluded", "Escluso")}</span>
          <button className="rp-button rp-end" onClick={() => update(correct(feedback, id))}>{tr("Restore", "Ripristina")}</button>
        </div>)}</div>}
    </Page> : matches.length ? <Page tr={tr} count={matches.length} key={minimum}>
      {(start, end) => <div className="rp-list">{matches.slice(start, end).map(s =>
        <GameRow key={s.id} game={games[s.id]} onGame={onGame} checked={selected.has(s.id)} toggle={() => toggle(s.id)}
          note={s.confirmed ? tr("Used to suggest similar games", "Usato per suggerire giochi simili") : reason(s, examples, rule, tr)}>
          <strong>{scoreLabel(s, examples, tr)}</strong>
          <div className="rp-row">
            <button className="rp-button" onClick={() => update(correct(feedback, s.id, s.confirmed ? undefined : "positive"))}>
              {s.confirmed ? tr("Stop using", "Rimuovi esempio") : tr("Use as example", "Usa come esempio")}
            </button>
            <button className="rp-button" onClick={() => update(correct(feedback, s.id, "excluded"))}>{tr("Exclude", "Escludi")}</button>
          </div>
        </GameRow>)}</div>}
    </Page> : <p className="rp-empty">
      {!examples ? tr("Enable a weight or choose examples with cached tags or details.", "Attiva un peso o scegli esempi con etichette o dettagli disponibili.") :
        tr("No matches. Lower the minimum score or try another collection.", "Nessuna corrispondenza. Abbassa il punteggio minimo o cambia raccolta.")}
    </p>}
  </>;
}

function Simulation({ tr, account, choices, target, games, review, onGame }: Section & {
  account: string; choices: SteamCollection[]; target: SteamCollection;
}) {
  const details = useGameStore(s => s.details);
  const tags = useTagsStore(s => s.tags);
  const [keys, setKeys] = useState([target.key]);
  const [error, setError] = useState(false);
  const [result, setResult] = useState<(ReturnType<typeof simulate> & { operation: CollectionOperation }) | null>(null);
  const { selected, toggle, clear, select } = useSelection<Proposal>();
  const chosen = new Set(keys);
  const targets = choices.filter(c => chosen.has(c.key));
  const names = new Map<string, number>();
  for (const c of choices) names.set(c.name, (names.get(c.name) ?? 0) + 1);
  const name = (c: SteamCollection) => names.get(c.name)! > 1 ? c.name + " · " + c.id : c.name;
  const rows = useMemo(() => result ? result.conflicts.concat(result.singles) : [], [result]);
  const stale = result && !current(result.operation);

  function run() {
    setError(false);
    clear();
    try {
      const rules = targets.map(c => readRule(c, key => localStorage.getItem(localKey(account, key))));
      setResult({ ...simulate(games, details, tags, rules), operation: captureCollectionOperation() });
    } catch {
      setError(true);
      setResult(null);
    }
  }

  return <>
    <div className="org-rules">
      {choices.map(c => <label key={c.key} className="rp-row">
        <input type="checkbox" checked={chosen.has(c.key)} onChange={e => {
          setKeys(e.target.checked ? [...keys, c.key] : keys.filter(k => k !== c.key));
          setResult(null);
          clear();
        }} />
        {name(c)} ({c.added.length})
      </label>)}
    </div>
    <div className="rp-row">
      <span className="rp-muted org-grow">{tr("Choose at least two collections. Each uses its own weights, cutoff and corrections.",
        "Scegli almeno due raccolte. Ognuna usa i propri pesi, la soglia e le correzioni salvate.")}</span>
      <button className="rp-button" disabled={targets.length < 2} onClick={run}>
        {tr("Run simulation", "Avvia simulazione")} ({targets.length})
      </button>
    </div>
    {error && <p role="alert">{tr("Could not read the saved rules. Check your local data.", "Impossibile leggere le regole salvate. Controlla i dati locali.")}</p>}
    {stale ? <p role="alert">{tr("Collections changed. Run the simulation again.", "Le raccolte sono cambiate. Ripeti la simulazione.")}</p> :
      result && (rows.length ? <>
        <div className="rp-row">
          <strong role="status">{tr("Conflicts", "Conflitti")} · {result.conflicts.length}</strong>
          <button className="rp-button" disabled={!result.singles.length}
            onClick={() => select([...selected, ...result.singles.flat()])}>
            {tr("Select unambiguous matches", "Seleziona senza conflitti")} ({result.singles.length})
          </button>
          {!!selected.size && <button className="rp-button" onClick={clear}>{tr("Clear selection", "Deseleziona")}</button>}
          <button className="rp-action rp-end" disabled={!selected.size}
            onClick={() => review({ kind: "rules", additions: assignments(selected) })}>
            {tr("Preview", "Anteprima")} ({selected.size})
          </button>
        </div>
        {!!result.conflicts.length && <p className="rp-muted">{tr(
          "Several rules suggest the same game. Choose the collections to include or leave them unchecked to skip.",
          "Più regole suggeriscono lo stesso gioco. Seleziona le raccolte desiderate o lascia le caselle vuote per saltarlo.")}</p>}
        <Page count={rows.length} tr={tr}>{(start, end) => <div className="rp-list">
          {rows.slice(start, end).map(group => {
            const id = group[0].suggestion.id;
            return <div key={id} className="org-pair">
              <div className="rp-row">
                <button className="org-open" onClick={() => onGame(id)}><strong>{games[id]?.name} #{id}</strong></button>
                {group.length > 1 && <span className="org-conflict">{tr("Conflict", "Conflitto")}</span>}
              </div>
              {group.map(item => <label key={item.target.key} className="rp-row">
                <input type="checkbox" checked={selected.has(item)} onChange={() => toggle(item)} />
                <span className="org-grow">{name(item.target)}
                  {!item.suggestion.confirmed && <span className="org-note rp-muted">{reason(item.suggestion, item.examples, item.rule, tr)}</span>}
                </span>
                {scoreLabel(item.suggestion, item.examples, tr)}
              </label>)}
            </div>;
          })}
        </div>}</Page>
      </> : <p className="rp-empty">{tr("No new matches. Check the score cutoffs.", "Nessuna nuova corrispondenza. Controlla le soglie.")}</p>)}
  </>;
}

type Cleanup = "software" | "tools" | "unused" | "unassigned";
type Issue = "duplicates" | "similar" | "empty" | Cleanup;

function Doctor(props: Section & { revision: number; account: string; demo: boolean }) {
  const { games, collections, tr, review, revision, account, demo } = props;
  const details = useGameStore(s => s.details);
  const apps = useFamilyStore(s => !demo && account === s.ownerSteamId ? s.apps : undefined);
  const { available, editions, duplicates, tools, unused, software } = useMemo(() =>
    inspectTitles(Object.values(games), details, apps), [games, details, apps]);
  const { similar, empty, categorized } = useMemo(() => inspectCollections(collections), [collections]);
  const unassigned = useMemo(() => available.filter(id => !categorized.has(id)), [available, categorized]);
  const issues = { duplicates: editions, similar, empty, software, tools, unused, unassigned };
  const labels: Record<Issue, string> = {
    duplicates: tr("Possible duplicates", "Possibili duplicati"),
    similar: tr("Similar collections", "Raccolte simili"),
    software: "Software",
    tools: tr("Tools & extras", "Strumenti ed extra"),
    unused: tr("Never used", "Mai usati"),
    empty: tr("Empty collections", "Raccolte vuote"),
    unassigned: tr("Uncategorized", "Senza categoria"),
  };
  const checks: Issue[] = ["duplicates", "similar", "empty"];
  const cleanup: Cleanup[] = ["software", "tools", "unused", "unassigned"];
  const keys = [...checks, ...cleanup];
  const [issue, setIssue] = useState<Issue>(() => keys.find(k => issues[k].length) ?? "duplicates");
  const count = issues[issue].length;

  function issueButton(k: Issue) {
    return <button key={k} className="rp-button" aria-pressed={issue === k} onClick={() => setIssue(k)}>
      {labels[k]} <span className="rp-end">{issues[k].length}</span>
    </button>;
  }
  return <section className="org-doctor">
    <div className="org-issues">
      {checks.map(issueButton)}
      <strong>{tr("Clean up", "Pulizia")}</strong>
      {cleanup.map(issueButton)}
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
        </> : <Assign {...props} key={issue + revision} ids={issue === "duplicates" ? duplicates : issues[issue]}
          groups={issue === "duplicates" ? editions : undefined} issue={issue} />}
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

function Assign({ issue, ids, groups, games, collections, tr, onGame, review }: Section & {
  issue: "duplicates" | Cleanup; ids: number[]; groups?: number[][];
}) {
  const [mode, setMode] = useState<"create" | "add" | "remove">("create");
  const [name, setName] = useState(issue === "duplicates" ? tr("Other editions", "Altre edizioni") :
    issue === "tools" ? tr("Tools and extras", "Strumenti ed extra") :
    issue === "software" ? "Software" : issue === "unused" ? tr("Never used", "Mai usati") : "");
  const [key, setKey] = useState("");
  const [query, setQuery] = useState("");
  const { selected, toggle, clear, select } = useSelection<number>();
  const target = collections.find(c => c.key === key) ?? collections[0];
  const names = useCategoryStore(s => s.collections);
  const conflict = mode === "create" && nameTaken(names, name);
  const members = useMemo(() => new Set(target?.added), [target]);
  const locale = tr("en", "it");
  const { eligible, visibleGroups } = useMemo(() => {
    const term = query.trim().toLocaleLowerCase(locale);
    const matches = (id: number) => !term || games[id].name.toLocaleLowerCase(locale).includes(term) || String(id).includes(term);
    const allowed = (id: number) => mode === "create" || members.has(id) === (mode === "remove");
    // Match the whole group to keep sibling editions side by side, including
    // those already in the destination. Only eligible IDs can be staged.
    const visibleGroups = groups?.filter(group => group.some(matches) && group.some(allowed));
    const eligible = visibleGroups ? visibleGroups.flat().filter(allowed) : ids.filter(id => allowed(id) && matches(id));
    return { eligible, visibleGroups };
  }, [ids, groups, games, mode, members, query, locale]);
  const picked = eligible.filter(id => selected.has(id));
  const ready = picked.length && (mode === "create" ? name.trim() && !conflict : target);
  const hint = {
    duplicates: tr("Compare editions by AppID and playtime. Search shows the whole group.",
      "Confronta le edizioni per AppID e tempo di gioco. La ricerca mostra il gruppo completo."),
    tools: tr("Steam type or title suggests a tool, demo or extra.", "Il tipo Steam o il titolo indica uno strumento, una demo o un extra."),
    software: tr("Applications identified by Steam type or software genre.", "Applicazioni riconosciute dal tipo Steam o dal genere software."),
    unused: tr("Steam shows zero minutes and no last launch.", "Steam indica zero minuti e nessuna data di avvio."),
    unassigned: tr("Titles outside your static collections.", "Titoli fuori dalle tue raccolte statiche."),
  }[issue];
  function row(id: number) {
    const disabled = mode !== "create" && members.has(id) !== (mode === "remove");
    const mins = games[id].playtime_forever;
    return <GameRow key={id} game={games[id]} onGame={onGame} disabled={disabled}
      note={disabled && (mode === "add" ? tr("Already in collection", "Già nella raccolta") : tr("Outside collection", "Fuori dalla raccolta"))}
      checked={!disabled && selected.has(id)} toggle={() => toggle(id)}>
      <span className="rp-muted">{mins < 60 ? mins + " min" : (Math.round(mins / 6) / 10).toLocaleString(locale) + " h"}</span>
    </GameRow>;
  }
  return <>
    <p className="rp-muted">{hint}</p>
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
    <Page key={JSON.stringify([query, mode, key])} tr={tr} count={visibleGroups?.length ?? eligible.length}>
      {(start, end) => visibleGroups ? <div className="rp-stack">
        {visibleGroups.slice(start, end).map(group => <section key={group[0]} className="rp-list">
          <h4 className="org-group-title">{games[group[0]].name} ({group.length})</h4>
          {group.map(row)}
        </section>)}
      </div> : <div className="rp-list">{eligible.slice(start, end).map(row)}</div>}
    </Page>
  </>;
}
