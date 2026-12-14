import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, PencilSimple, Star, Trash, X } from "@phosphor-icons/react";
import { isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { writeTextFile } from "@tauri-apps/plugin-fs";
import { bestAvailableReleaseDate } from "../../lib/releaseDates";
import { captureCollectionOperation, type CollectionOperation } from "../../lib/collectionOperations";
import { current, preview, stage, undoStage } from "./arrangeChanges";
import { SelectMenu } from "../ui/SelectMenu";
import { useCategoryStore } from "../../stores/categoryStore";
import { useCustomArtworkStore } from "../../stores/customArtworkStore";
import { useFamilyStore } from "../../stores/familyStore";
import { useGameStore } from "../../stores/gameStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { useSteamAppIndexStore } from "../../stores/steamAppIndexStore";
import { Cover } from "./Cover";
import { useLocal } from "./useLocal";
import type { StudioProps } from "./types";
import {
  byRelease, collectionIds, findDlc, gamesWithoutDlcData, moveEntry, nameKey, ordered, replaceEntry, suggestGroups,
  type Entry, type Group, type GroupKind, type Order,
} from "./catalogModel";
import { applyArt, artCurrent, exportArt, previewArt, previewSessionArt, reverseArt, type ArtChange } from "./catalogArtwork";
import "./catalog.css";

type Tab = GroupKind | "dlc" | "art";
const labels = (it: boolean) => (en: string, italian: string) => it ? italian : en;

export function Catalog(props: StudioProps & {initialView?:string}) {
  const [tab, select] = useState<Tab>(props.initialView==="editions"||props.initialView==="dlc"||props.initialView==="art"?props.initialView:"series");
  const tr = labels(props.it);
  const tabs = { series: tr("Franchises", "Serie"), editions: tr("Editions", "Edizioni"),
    dlc: "DLC", art: tr("Artwork", "Immagini") };
  return <div className="rp-stack rp-catalog">
    <div className="rp-tabs">
      {(Object.keys(tabs) as Tab[]).map(key =>
        <button key={key} aria-pressed={tab === key} onClick={() => select(key)}>{tabs[key]}</button>)}
    </div>
    {tab === "art" ? <Artwork {...props} key={props.account}/> :
      tab === "dlc" ? <DlcList {...props}/> :
        <Groups {...props} kind={tab} key={props.account + tab}/>}
  </div>;
}

function Action({ title, children, click, disabled, active }: {
  title: string; children: ReactNode; click: () => void; disabled?: boolean; active?: boolean;
}) {
  return <button type="button" className="rp-button cat-icon" title={title} aria-label={title}
    disabled={disabled} aria-pressed={active} onClick={click}>{children}</button>;
}

function Search({ value, set, label }: { value: string; set: (s: string) => void; label: string }) {
  return <input className="rp-field cat-grow" type="search" aria-label={label} placeholder={label}
    value={value} onChange={e => set(e.target.value)}/>;
}

function NameForm({ name, label, action, submit, cancel }: {
  name: string; label: string; action: string; submit: (value: string) => void; cancel: string;
}) {
  const [value, set] = useState(name);
  return <form className="rp-row cat-grow" onSubmit={event => {
    event.preventDefault();
    if (value.trim()) submit(value.trim());
  }}>
    <label className="cat-grow">{label}
      <input className="rp-field" required maxLength={160} value={value} onChange={e => set(e.target.value)}/>
    </label>
    <button className="rp-action" disabled={!value.trim()}>{action}</button>
    <Action click={() => submit("")} title={cancel}><X/></Action>
  </form>;
}

function Groups({ kind, ...props }: StudioProps & { kind: GroupKind }) {
  const tr = labels(props.it);
  const library = useGameStore(s => s.games);
  const details = useGameStore(s => s.details);
  const [saved, setSaved, undo] = useLocal<Record<string, Group | null>>(props.account, "catalog-" + kind, {});
  const [key, choose] = useState("");
  const [creating, create] = useState(false);
  const [query, search] = useState("");
  const [limit, show] = useState(60);
  const suggestions = useMemo(() => suggestGroups(library, kind), [library, kind]);
  const groups = [...Object.values(saved).filter((g): g is Group => !!g),
    ...suggestions.filter(g => !(g.key in saved))];
  const needle = nameKey(query);
  const found = needle ? groups.filter(g => nameKey(g.name).includes(needle) ||
    g.entries.some(e => nameKey(e.name).includes(needle))) : groups;
  const selected = found.find(g => g.key === key) ?? found[0];
  const group = selected && !saved[selected.key]
    ? { ...selected, entries: byRelease(selected.entries, details) } : selected;
  const change = (next: Group | null) => {
    const id = next?.key ?? group.key;
    setSaved(prev => ({ ...prev, [id]: next }));
    choose(id);
    search("");
  };
  return <div className="cat-layout">
    <div className="rp-panel rp-stack">
      <div className="rp-row">
        <Search value={query} set={search} label={tr("Find a title", "Cerca titolo")}/>
        <button className="rp-button" onClick={() => create(true)}>{tr("New", "Crea")}</button>
      </div>
      {creating && <NameForm name="" label={kind === "series" ? tr("Franchise name", "Nome serie") :
        tr("Game title", "Titolo del gioco")} action={tr("Create", "Crea")} cancel={tr("Cancel", "Annulla")}
        submit={name => {
          if (name) change({ key: "manual-" + crypto.randomUUID(), name, entries: [] });
          create(false);
        }}/>}
      {found.length ? <div className="cat-nav">
        {found.slice(0, limit).map(g => <button key={g.key} aria-pressed={group.key === g.key}
          className="rp-row" onClick={() => choose(g.key)}>
          <span className="cat-grow">{g.name}</span><span>{g.entries.length}</span>
        </button>)}
        {found.length > limit && <button className="rp-button" onClick={() => show(limit + 60)}>
          {tr("Show more", "Mostra altri")}</button>}
      </div> : <div className="rp-muted">{tr("No matches", "Nessun risultato")}</div>}
      {undo && <button className="rp-button" onClick={undo}>{tr("Undo last edit", "Annulla ultima modifica")}</button>}
    </div>
    {group ? <GroupEditor {...props} key={group.key} group={group} kind={kind}
      suggested={!saved[group.key]} change={change}/> :
      <div className="rp-empty">{needle ? tr("Try a different title.", "Prova un altro titolo.") :
        kind === "series" ? tr("Create a franchise to add games.", "Crea una serie per aggiungere giochi.") :
        tr("Create a group to compare editions.", "Crea un gruppo per confrontare le edizioni.")}</div>}
  </div>;
}

function GroupEditor({ group, kind, suggested, change, ...props }: StudioProps & {
  group: Group; kind: GroupKind; suggested: boolean; change: (g: Group | null) => void;
}) {
  const tr = labels(props.it);
  const library = useGameStore(s => s.games);
  const details = useGameStore(s => s.details);
  const [order, setOrder] = useState<Order>("release");
  const [editing, edit] = useState("");
  const [confirm, ask] = useState(false);
  const [adding, add] = useState(false);
  const [linking, link] = useState<Entry>();
  const [review, stage] = useState(false);
  const entries = ordered(group, order);
  const cancel = tr("Cancel", "Annulla");
  const saveText = tr("Save", "Salva");
  const title = tr("Title", "Titolo");
  const name = tr("Group name", "Nome gruppo");
  return <section className="rp-panel rp-stack">
    {editing === "name" ? <NameForm name={group.name} label={name} action={saveText}
      cancel={cancel} submit={value => { if (value) change({ ...group, name: value }); edit(""); }}/> :
      <div className="rp-row">
        <div className="cat-grow">
          <h3 className="rp-title">{group.name}</h3>
          {suggested && <span className="rp-muted">{tr("Suggested from titles", "Suggerimento dai titoli")}</span>}
        </div>
        {suggested && <button className="rp-button" onClick={() => change(group)}>{tr("Keep", "Conferma")}</button>}
        <Action title={tr("Rename group", "Rinomina gruppo")} click={() => edit("name")}><PencilSimple/></Action>
        <Action title={tr("Remove group", "Rimuovi gruppo")} click={() => ask(true)}><Trash/></Action>
      </div>}
    {confirm && <div className="rp-row">
      <span className="cat-grow">{tr("Remove this group from the catalog?", "Rimuovere il gruppo dal catalogo?")}</span>
      <button className="rp-button" onClick={() => ask(false)}>{cancel}</button>
      <button className="rp-button" onClick={() => change(null)}>{tr("Remove", "Rimuovi")}</button>
    </div>}
    {kind === "series" && <div className="rp-tabs">
      <button aria-pressed={order === "release"} onClick={() => setOrder("release")}>{tr("Release order", "Uscita")}</button>
      <button aria-pressed={order === "story"} onClick={() => setOrder("story")}>{tr("Story order", "Cronologia")}</button>
    </div>}
    {order === "story" && !group.story && entries.length > 1 && <p className="rp-muted">
      {tr("Move games to set the timeline. It starts in release order.",
        "Sposta i giochi per definire la cronologia. Si parte dall’ordine di uscita.")}</p>}
    {kind === "editions" && entries.length > 1 && <p className="rp-muted">
      {tr("Mark your preferred edition with a star.", "Seleziona la stella sull’edizione che preferisci.")}</p>}
    <div className="cat-list">
      {entries.map((entry, i) => {
        const game = entry.id && library[entry.id];
        const date = game && bestAvailableReleaseDate(details[game.appid]);
        const preferred = group.preferred === entry.key;
        const missing = !game || game.is_collection_only;
        const label = game ? game.name : entry.name;
        return <div className="rp-row" key={entry.key}>
          {editing === entry.key ? <NameForm name={entry.name} label={title} action={saveText}
            cancel={cancel} submit={value => {
              if (value) change(replaceEntry(group, entry.key, { ...entry, name: value }));
              edit("");
            }}/> : <>
            <span className="rp-muted">{i + 1}</span>
            {game && <div className="cat-cover"><Cover id={game.appid} name={label}/></div>}
            <div className="cat-grow">
              {game ? <button className="cat-link" onClick={() => props.onGame(game.appid)}>{label}</button> : label}
              <div className="rp-muted">{missing ? tr("Outside library", "Fuori libreria") :
                date || tr("Release unknown", "Uscita sconosciuta")}</div>
            </div>
            {kind === "editions" && !missing && <Action title={tr("Preferred edition", "Edizione preferita") + " · " + label}
              active={preferred} click={() => change({ ...group, preferred: preferred ? undefined : entry.key })}>
              <Star weight={preferred ? "fill" : "regular"}/></Action>}
            {!game && <>
              <button className="rp-button" onClick={() => { link(entry); add(true); }}>{tr("Link", "Collega")}</button>
              <Action title={tr("Edit title", "Modifica titolo")} click={() => edit(entry.key)}><PencilSimple/></Action>
            </>}
            <div className="rp-row cat-tools">
              <Action title={tr("Move up", "Sposta su") + " · " + label} disabled={i === 0}
                click={() => change(moveEntry(group, order, i, i - 1))}><ArrowUp/></Action>
              <Action title={tr("Move down", "Sposta giù") + " · " + label} disabled={i === entries.length - 1}
                click={() => change(moveEntry(group, order, i, i + 1))}><ArrowDown/></Action>
              <Action title={tr("Remove", "Rimuovi") + " · " + label}
                click={() => change(replaceEntry(group, entry.key))}><X/></Action>
            </div>
          </>}
        </div>;
      })}
    </div>
    <div className="rp-row">
      <button className="rp-button" onClick={() => { link(undefined); add(!adding); }}>{adding ? cancel : tr("Add title", "Aggiungi titolo")}</button>
      {kind === "series" && order === "release" && entries.length > 1 && <button className="rp-button"
        onClick={() => change({ ...group, entries: byRelease(entries, details) })}>{tr("Sort by date", "Ordina per data")}</button>}
      {!review && <button className="rp-action rp-end" disabled={!collectionIds(group, library, false).length}
        onClick={() => stage(true)}>{tr("Review collection", "Rivedi raccolta")}</button>}
    </div>
    {adding && <AddEntry key={linking?.key ?? "add"} group={group} it={props.it} linking={linking} submit={entry => {
      change(linking ? replaceEntry(group, linking.key, entry) : { ...group, entries: [...group.entries, entry] });
      add(false);
      link(undefined);
    }}/>}
    {review && <Stage key={JSON.stringify(group)} group={group} it={props.it} close={() => stage(false)}/>}
  </section>;
}

function AddEntry({ group, it, submit, linking }: {
  group: Group; it: boolean; submit: (e: Entry) => void; linking?: Entry;
}) {
  const tr = labels(it);
  const [query, search] = useState(linking?.name ?? "");
  const library = useGameStore(s => s.games);
  const ids = new Set(group.entries.map(e => e.id));
  const needle = nameKey(query);
  const results = needle ? Object.values(library).filter(g => !ids.has(g.appid) &&
    (nameKey(g.name).includes(needle) || String(g.appid) === needle)).slice(0, 12) : [];
  return <div className="rp-stack">
    <Search label={tr("Title or AppID", "Titolo o AppID")} value={query} set={search}/>
    <div className="cat-nav">
      {results.map(g => <button className="rp-row" key={g.appid}
        onClick={() => submit({ key: String(g.appid), id: g.appid, name: g.name })}>
        <span className="cat-grow">{g.name}</span><span className="rp-muted">{g.appid}</span>
      </button>)}
    </div>
    {linking && needle && !results.length && <span className="rp-muted">{tr("No matches", "Nessun risultato")}</span>}
    {!linking && needle && <button className="rp-button" disabled={group.entries.some(e => nameKey(e.name) === needle)}
      onClick={() => submit({ key: crypto.randomUUID(), name: query.trim() })}>
      {tr("Add as missing title", "Aggiungi come titolo mancante")}</button>}
  </div>;
}

function Stage({ group, it, close }: { group: Group; it: boolean; close: () => void }) {
  const tr = labels(it);
  const library = useGameStore(s => s.games);
  const collections = useCategoryStore(s => s.collections);
  const [name, rename] = useState(group.name);
  const [only, setOnly] = useState(!!group.preferred);
  const [profile] = useState(captureCollectionOperation);
  const [staged, setStaged] = useState<CollectionOperation>();
  const [error, fail] = useState(false);
  const ids = collectionIds(group, library, only);
  const conflict = collections.some(c => nameKey(c.name) === nameKey(name));
  const cancel = <button className="rp-button" onClick={close}>{tr("Close", "Chiudi")}</button>;
  if (staged) return <div className="rp-row" role="status">
    <span className="cat-grow">{tr("Collection staged locally", "Raccolta preparata in locale")}</span>
    {current(staged) && useCategoryStore.getState().canUndo() && <button className="rp-button" onClick={() => {
      undoStage(staged);
      close();
    }}>{tr("Undo", "Annulla")}</button>}{cancel}
  </div>;
  return <div className="rp-stack">
    <label>{tr("New Steam collection", "Nuova raccolta Steam")}
      <input className="rp-field" value={name} maxLength={128} onChange={e => rename(e.target.value)}/>
    </label>
    {group.preferred && <label className="rp-row">
      <input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)}/>
      {tr("Preferred edition only", "Solo l’edizione preferita")}
    </label>}
    <ul className="cat-scroll">{ids.map(id => <li key={id}>{library[id].name} <span className="rp-muted">#{id}</span></li>)}</ul>
    <p className="rp-muted">{tr("Only library titles. Changes stay pending until you save to Steam.",
      "Solo titoli in libreria. Le modifiche restano in sospeso fino al salvataggio su Steam.")}</p>
    {conflict && <p role="alert">{tr("That name is taken.", "Il nome è già in uso.")}</p>}
    {error && <p role="alert">{tr("Library changed. Reopen the review.", "Libreria cambiata. Riapri la verifica.")}</p>}
    <div className="rp-row">{cancel}
      <button className="rp-action" disabled={error || !name.trim() || conflict || !ids.length} onClick={() => {
        if (!current(profile) || useGameStore.getState().games !== library) return fail(true);
        const plan = preview({ kind: "create", name, ids });
        const after = plan && stage(plan);
        if (!after) return fail(true);
        setStaged(after);
      }}>{tr("Stage collection", "Prepara raccolta")} ({ids.length})</button>
    </div>
  </div>;
}

function DlcList({ it, onGame, demo }: StudioProps) {
  const tr = labels(it);
  const games = useGameStore(s => s.games);
  const details = useGameStore(s => s.details);
  const index = useSteamAppIndexStore(s => s.data.apps);
  const steamId = useSettingsStore(s => s.steamId64);
  const family = useFamilyStore(s => !demo && steamId && steamId === s.ownerSteamId ? s.apps : null);
  const [query, search] = useState("");
  const [filter, show] = useState("");
  const [limit, setLimit] = useState(60);
  const rows = useMemo(() => findDlc(games, details, family ?? {}, demo ? {} : index), [games, details, family, demo, index]);
  const unknown = useMemo(() => gamesWithoutDlcData(games, details, rows), [games, details, rows]);
  const status = { owned: tr("Owned", "Posseduti"), shared: tr("Shared", "Condivisi"),
    unknown: tr("Ownership unknown", "Possesso sconosciuto") };
  const needle = nameKey(query);
  const visible = rows.filter(row => (!filter || row.ownership === filter) &&
    (!needle || nameKey(row.name + " " + (row.base ?? "") + " " + row.id).includes(needle)));
  const unverified = needle ? unknown.filter(g => nameKey(g.name + " " + g.appid).includes(needle)) : unknown;
  return <section className="rp-panel rp-stack">
    <div className="rp-row">
      <Search value={query} set={search} label={tr("Game or DLC", "Gioco o DLC")}/>
      <SelectMenu ariaLabel={tr("Ownership", "Possesso")} value={filter} onChange={show} options={[
        { value: "", label: tr("All", "Tutti") + " (" + rows.length + ")" },
        ...Object.entries(status).map(([value, text]) => ({
          value, label: text + " (" + rows.filter(row => row.ownership === value).length + ")",
        })),
      ]}/>
    </div>
    <p className="rp-muted">{tr("Local metadata may omit DLC. A title match alone cannot confirm the type.",
      "I dati locali possono omettere alcuni DLC. Il titolo da solo non conferma il tipo di contenuto.")}</p>
    <div className="cat-list">
      {visible.slice(0, limit).map(row => <div className="rp-row" key={row.id}>
        {games[row.id] && <div className="cat-cover"><Cover id={row.id} name={row.name}/></div>}
        <div className="cat-grow">
          {games[row.id] ? <button className="cat-link" onClick={() => onGame(row.id)}>{row.name}</button> : row.name}
          <div className="rp-muted">{row.base || tr("Base game unknown", "Gioco base sconosciuto")} · #{row.id}</div>
        </div>
        <span className="rp-muted">{row.evidence === "metadata" ? tr("Metadata", "Metadati") :
          tr("Possible add-on", "Possibile extra")}</span>
        <span>{status[row.ownership]}</span>
      </div>)}
    </div>
    {!visible.length && <div className="rp-empty">{rows.length ? tr("No matches", "Nessun risultato") :
      tr("No DLC identified in the local data.", "Nessun DLC identificato nei dati locali.")}</div>}
    {visible.length > limit && <button className="rp-button" onClick={() => setLimit(limit + 60)}>
      {tr("Show more", "Mostra altri")}</button>}
    {!filter && !!unverified.length && <details>
      <summary>{tr("Games without a DLC list", "Giochi senza elenco dei DLC")} ({unverified.length})</summary>
      <div className="cat-nav">
        {unverified.slice(0, limit).map(game => <button className="rp-row" key={game.appid}
          onClick={() => onGame(game.appid)}>
          <span className="cat-grow">{game.name}</span>
          <span className="rp-muted">{tr("No metadata", "Dati assenti")}</span>
        </button>)}
      </div>
      {unverified.length > limit && <button className="rp-button" onClick={() => setLimit(limit + 60)}>
        {tr("Show more", "Mostra altri")}</button>}
    </details>}
  </section>;
}

async function downloadArt(data: string) {
  const filename = "repressurizer-artwork.json";
  if (isTauri()) {
    const path = await save({ defaultPath: filename, filters: [{ name: "JSON", extensions: ["json"] }] });
    if (path) await writeTextFile(path, data);
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function ArtReview({ changes, it }: { changes: ArtChange[]; it: boolean }) {
  const games = useGameStore(s => s.games);
  const tr = labels(it);
  const [images, load] = useState<ArtChange[]>();
  return <>
    <label className="rp-row"><input type="checkbox" checked={images === changes} onChange={e => load(e.target.checked ? changes : undefined)}/>
      {tr("Load previews from these URLs", "Carica anteprime da questi URL")}</label>
    <div className="cat-list cat-scroll">
      {changes.map(({ id, before, after }) => <div key={id}>
        <strong>{games[id]?.name || tr("Outside library", "Fuori libreria")} #{id}</strong>
        {(["headerUrl", "capsuleUrl"] as const).map(field => {
          const from = before[field];
          const to = after[field];
          const label = field === "headerUrl" ? tr("Header", "Copertina") : tr("Capsule", "Miniatura");
          const original = tr("Default", "Predefinita");
          if ((from || "") === (to || "")) return null;
          return <div key={field} className="rp-row cat-change">
            <span>{label}</span>
            <div className="cat-grow">
              <div className="rp-muted"><del>{from || original}</del></div>
              <div>{to || original}</div>
            </div>
            {images === changes && to && <img className="cat-preview" referrerPolicy="no-referrer" loading="lazy"
              alt={tr("Image unavailable", "Immagine non disponibile")} src={to}/>}
          </div>;
        })}
      </div>)}
    </div>
  </>;
}

function Artwork({ it, demo, account }: StudioProps) {
  const tr = labels(it);
  const games = useGameStore(s => s.games);
  const overrides = useCustomArtworkStore(s => s.overrides);
  const ready = useCustomArtworkStore(s => s.hydrated);
  const [text, setText] = useState("");
  const [review, setReview] = useState<ReturnType<typeof previewArt>>();
  const [undo, setUndo] = useLocal<ArtChange[]>(account, "catalog-artwork-rollback", []);
  const [busy, setBusy] = useState(false);
  const [message, report] = useState("");
  const [query, search] = useState("");
  const [limit, setLimit] = useState(30);
  const ids = useMemo(() => Object.keys(overrides).map(Number), [overrides]);
  const needle = nameKey(query);
  const visible = needle ? ids.filter(id => nameKey((games[id]?.name ?? "") + " " + id).includes(needle)) : ids;
  const errors = {
    format: tr("Invalid row or backup", "Riga o backup non valido"),
    empty: tr("No images", "Nessuna immagine"),
    missing: tr("Title or ID not in library", "Titolo o ID assente dalla libreria"),
    ambiguous: tr("Multiple matches. Use AppID.", "Più risultati. Usa l’AppID."),
    url: tr("Invalid HTTPS URL", "URL HTTPS non valido"),
    duplicate: tr("Repeated game", "Gioco ripetuto"),
  };
  const messages = {
    stale: tr("Artwork changed. Check the preview again.", "Immagini cambiate. Ricontrolla l’anteprima."),
    saved: tr("Artwork updated.", "Immagini aggiornate."),
    reverted: tr("Save failed. Previous images restored.", "Salvataggio fallito. Immagini precedenti ripristinate."),
    failed: tr("Save failed. Check the files before closing.", "Salvataggio fallito. Verifica i file prima di chiudere."),
  };
  const sessionOnly = demo && !isTauri();
  const blocked = busy || (demo ? !sessionOnly : !ready);
  function draft(value: string) {
    setText(value);
    setReview(undefined);
    report("");
  }
  async function commit(changes: ArtChange[]) {
    if (blocked) return;
    setBusy(true);
    try {
      const result = sessionOnly ? previewSessionArt(changes) : await applyArt(changes);
      if (result === "saved") {
        setUndo(reverseArt(changes));
        draft("");
      }
      report(messages[result]);
    } catch { report(messages.failed); }
    finally { setBusy(false); }
  }
  return <section className="rp-panel rp-stack">
    <div className="rp-row">
      <h3 className="rp-title cat-grow">{tr("Import artwork", "Importa immagini")}</h3>
      <button className="rp-button" disabled={!ids.length || busy} onClick={() =>
        downloadArt(exportArt(overrides)).catch(() => report(tr("Export failed.", "Esportazione fallita.")))}>
        {tr("Export backup", "Esporta backup")}</button>
      {undo.length > 0 && <button className="rp-button" disabled={blocked || !artCurrent(undo, overrides)}
        onClick={() => { draft(""); setReview({ changes: undo, issues: [] }); }}>
        {tr("Undo last batch", "Annulla ultimo lotto")}</button>}
    </div>
    <label>{tr("AppID or title | HTTPS header URL | optional capsule URL",
      "AppID o titolo | URL HTTPS copertina | URL miniatura facoltativo")}
      <textarea className="rp-field" rows={4} disabled={busy} value={text}
        placeholder="620 | https://example.com/portal2.jpg" spellCheck={false} onChange={e => draft(e.target.value)}/>
    </label>
    <div className="rp-row">
      <label className="cat-grow">{tr("Text file or JSON backup", "File di testo o backup JSON")}
        <input type="file" accept=".txt,.tsv,.csv,.json" disabled={busy} onChange={async event => {
          const input = event.currentTarget;
          const file = input.files?.[0];
          if (!file) return;
          input.value = "";
          setBusy(true);
          try {
            const value = await file.text();
            draft(value);
            setReview(previewArt(value, games, overrides));
          } catch { report(tr("Could not read file.", "Lettura file fallita.")); }
          finally { setBusy(false); }
        }}/>
      </label>
      <button className="rp-button" disabled={!text.trim() || busy}
        onClick={() => { report(""); setReview(previewArt(text, games, overrides)); }}>
        {tr("Preview", "Anteprima")}</button>
    </div>
    {message && <div role="status">{message}</div>}
    {review && <div className="rp-stack">
      {!!review.issues.length && <ul className="cat-scroll" role="alert">
        {review.issues.map(({ row, issue }) => <li key={row}>{tr("Row", "Riga")} {row} · {errors[issue]}</li>)}
      </ul>}
      {review.changes.length ? <>
        <ArtReview changes={review.changes} it={it}/>
        <p className="rp-muted">{sessionOnly ? tr("Changes last for this demo session.", "Le modifiche durano per questa sessione demo.") :
          tr("Artwork changes apply to all profiles on this device.",
            "Le modifiche alle immagini valgono per tutti i profili sul dispositivo.")}</p>
        <div className="rp-row">
          <button className="rp-button" disabled={busy} onClick={() => setReview(undefined)}>{tr("Cancel", "Annulla")}</button>
          <button className="rp-action" disabled={blocked || !!review.issues.length} onClick={() => commit(review.changes)}>
            {tr("Apply changes", "Applica modifiche")} ({review.changes.length})</button>
        </div>
      </> : !review.issues.length && <p>{tr("Nothing to update.", "Nessuna modifica.")}</p>}
    </div>}
    <div className="rp-row">
      <h3 className="rp-title">{tr("Custom artwork", "Immagini personalizzate")} ({ids.length})</h3>
      {ids.length > 0 && <Search label={tr("Title or AppID", "Titolo o AppID")} value={query} set={search}/>}
    </div>
    <div className="cat-list">
      {visible.slice(0, limit).map(id => <div key={id} className="rp-row">
        <div className="cat-cover"><Cover id={id} name={games[id]?.name ?? String(id)}/></div>
        <div className="cat-grow">{games[id]?.name || "App " + id}
          <div className="rp-muted">{[overrides[id].headerUrl && tr("Header", "Copertina"),
            overrides[id].capsuleUrl && tr("Capsule", "Miniatura")].filter(Boolean).join(" · ")}</div>
        </div>
        <button className="rp-button" disabled={busy} onClick={() => {
          draft("");
          setReview({ changes: [{ id, before: overrides[id], after: {} }], issues: [] });
        }}>{tr("Restore default", "Ripristina originale")}</button>
      </div>)}
    </div>
    {visible.length > limit && <button className="rp-button" onClick={() => setLimit(limit + 30)}>
      {tr("Show more", "Mostra altri")}</button>}
  </section>;
}
