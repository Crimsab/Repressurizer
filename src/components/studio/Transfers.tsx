import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowCounterClockwise, CaretLeft, CaretRight, Files, SteamLogo } from "@phosphor-icons/react";
import { useGameStore } from "../../stores/gameStore";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";
import { useLocal } from "./useLocal";
import {
  externalKey, filterEntries, ImportError, libraryEntries, maxBytes, maxFiles, maxRows,
  planImport, readImport, steamIndex,
  type ExternalGame, type ImportBatch, type ImportSource, type LibraryScope,
} from "./transfersData";
import "./transfers.css";

const pageSize = 30;
const sources: ImportSource[] = ["Auto", "Epic", "GOG", "Playnite"];

function labels(it: boolean) {
  const tr = (en: string, itText: string) => it ? itText : en;
  const number = new Intl.NumberFormat(it ? "it-IT" : "en-US").format;
  const platform = (value: string) => value === "Other" ? tr("Other", "Altro") : value;
  return { tr, number, platform };
}

function Pages({ total, offset, setOffset, it }: {
  total: number; offset: number; setOffset: (start: number) => void; it: boolean;
}) {
  const { tr, number } = labels(it);
  if (!total) return null;
  return <div className="rp-row rp-end rp-transfer-pages">
    <span className="rp-muted" role="status">{total > pageSize
      ? number(offset + 1) + "–" + number(Math.min(offset + pageSize, total)) + " / " + number(total)
      : number(total)}</span>
    {total > pageSize && <>
      <button className="rp-button" disabled={!offset} aria-label={tr("Previous page", "Pagina precedente")}
        onClick={() => setOffset(offset - pageSize)}><CaretLeft size={16} /></button>
      <button className="rp-button" disabled={offset + pageSize >= total} aria-label={tr("Next page", "Pagina successiva")}
        onClick={() => setOffset(offset + pageSize)}><CaretRight size={16} /></button>
    </>}
  </div>;
}

function provenance(game: ExternalGame) {
  return [game.source, game.file, game.externalId].filter(Boolean).join(" / ");
}

function Preview({ it, batch, current, onCancel, onAdd }: {
  it: boolean;
  batch: ImportBatch;
  current: ExternalGame[];
  onCancel: () => void;
  onAdd: (games: ExternalGame[]) => void;
}) {
  const { number, tr, platform } = labels(it);
  const steam = useGameStore(s => s.games);
  const { additions, duplicates } = useMemo(() => planImport(current, batch.games), [batch, current]);
  const [excluded, setExcluded] = useState(new Set<string>());
  const [unlinked, setUnlinked] = useState(new Set<string>());
  const [offset, setOffset] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const all = [...additions, ...duplicates];
  const selected = additions.filter(game => !excluded.has(game.id));
  const links = selected.filter(game => game.steamId && !unlinked.has(game.id));
  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };

  return <section className="rp-panel rp-stack">
    <div className="rp-row">
      <h3 className="rp-title" ref={heading} tabIndex={-1}>{tr("Import preview", "Anteprima importazione")}</h3>
      <button className="rp-button rp-end" onClick={onCancel}>{tr("Cancel", "Annulla")}</button>
      <button className="rp-action" disabled={!selected.length}
        onClick={() => onAdd(selected.map(game => unlinked.has(game.id) ? { ...game, steamId: undefined } : game))}>
        {tr("Import locally", "Importa in locale")} ({number(selected.length)})
      </button>
    </div>
    <div className="rp-row rp-muted">
      {additions.length > 0 && <button className="rp-button"
        onClick={() => setExcluded(new Set(selected.length ? additions.map(game => game.id) : []))}>
        {selected.length ? tr("Clear selection", "Deseleziona tutto") : tr("Select all", "Seleziona tutto")}
      </button>}
      <span role="status">{tr("Steam matches", "Corrispondenze Steam")} {number(links.length)}</span>
      <span>{tr("Duplicates", "Duplicati")} {number(duplicates.length)}</span>
      {batch.invalid > 0 && <span>{tr("Invalid rows", "Righe non valide")} {number(batch.invalid)}</span>}
      <Pages total={all.length} offset={offset} setOffset={setOffset} it={it} />
    </div>
    <ul className="rp-list">
      {all.slice(offset, offset + pageSize).map((game, i) => {
        const duplicate = offset + i >= additions.length;
        const id = game.steamId;
        return <li className="rp-row" key={offset + i}>
          <label className="rp-row rp-transfer-game">
            <input type="checkbox" disabled={duplicate} checked={!duplicate && !excluded.has(game.id)}
              onChange={() => setExcluded(toggle(excluded, game.id))} />
            <span>{game.name}<span className="rp-muted rp-transfer-source">{provenance(game)}</span></span>
          </label>
          <span>{platform(game.platform)}</span>
          {duplicate ? <span className="rp-muted">{tr("Duplicate", "Duplicato")}</span>
            : id && <label className="rp-row rp-transfer-match">
              <input type="checkbox" disabled={excluded.has(game.id)} checked={!excluded.has(game.id) && !unlinked.has(game.id)}
                onChange={() => setUnlinked(toggle(unlinked, game.id))} />
              <span>{tr("Link to Steam", "Collega a Steam")}
                <span className="rp-muted rp-transfer-source">{steam[id]?.name} (#{id})</span>
              </span>
            </label>}
        </li>;
      })}
    </ul>
  </section>;
}

function Library({ it, onGame, current }: Pick<StudioProps, "it" | "onGame"> & { current: ExternalGame[] }) {
  const { tr, number, platform } = labels(it);
  const steam = useGameStore(s => s.games);
  const [scope, setScope] = useState<LibraryScope>(current.length ? "imported" : "all");
  const [store, setStore] = useState("");
  const [search, setSearch] = useState("");
  const [start, setStart] = useState(0);
  const games = useMemo(() => {
    const collator = new Intl.Collator(it ? "it" : "en", { numeric: true, sensitivity: "base" });
    return libraryEntries(Object.values(steam), current).sort((a, b) => collator.compare(a.name, b.name));
  }, [steam, current, it]);
  const stores = useMemo(() => [...new Set(games.flatMap(game => game.platforms))].sort(), [games]);
  const filtered = useMemo(() => filterEntries(games, scope, store, search), [games, scope, store, search]);
  const offset = start >= filtered.length ? 0 : start;
  const scopes: [LibraryScope, string][] = [
    ["all", tr("All games", "Tutti i giochi")], ["imported", tr("Imported", "Importati")],
    ["linked", tr("Linked to Steam", "Collegati a Steam")],
  ];
  return <section className="rp-panel rp-stack">
    <search className="rp-row">
      <div className="rp-tabs">
        {scopes.map(([value, name]) => <button key={value} aria-pressed={scope === value}
          onClick={() => { setScope(value); setStart(0); }}>{name}</button>)}
      </div>
      <select className="rp-field" value={store} aria-label={tr("Platform", "Piattaforma")}
        onChange={event => { setStore(event.target.value); setStart(0); }}>
        <option value="">{tr("All platforms", "Tutte le piattaforme")}</option>
        {stores.map(name => <option value={name} key={name}>{platform(name)}</option>)}
      </select>
      <input type="search" className="rp-field rp-transfer-search" placeholder={tr("Search titles", "Cerca titolo")}
        aria-label={tr("Search titles", "Cerca titolo")} value={search} maxLength={256}
        onChange={event => { setSearch(event.target.value); setStart(0); }} />
      <Pages total={filtered.length} offset={offset} setOffset={setStart} it={it} />
    </search>
    {!filtered.length && <div className="rp-empty">{tr("No games found", "Nessun gioco trovato")}</div>}
    <ul className="rp-list">
      {filtered.slice(offset, offset + pageSize).map(game => {
        const id = game.steamId;
        return <li className="rp-row" key={id ?? game.copies[0].id}>
          {id && <span className="rp-transfer-cover" aria-hidden="true"><Cover id={id} name={game.name} /></span>}
          <div className="rp-transfer-game">
            {game.name}
            {game.copies.map(copy => <span className="rp-muted rp-transfer-source" key={copy.id}>
              {copy.name !== game.name && copy.name + " / "}{provenance(copy)}
            </span>)}
          </div>
          <span className="rp-transfer-stores">{game.platforms.map(platform).join(", ")}</span>
          {id && <button className="rp-button" aria-label={tr("Steam details for ", "Dettagli Steam di ") + game.name}
            onClick={() => onGame(id)}><SteamLogo size={16} />{tr("Details", "Dettagli")}</button>}
        </li>;
      })}
    </ul>
    {current.length > 0 && <span className="rp-muted">{tr("Imported copies", "Copie importate")} {number(current.length)}</span>}
  </section>;
}

export function Transfers(props: StudioProps) {
  const [current, setCurrent, undo] = useLocal<ExternalGame[]>(props.account, externalKey, []);
  function save(games: ExternalGame[]) {
    setCurrent(previous => {
      const { additions } = planImport(previous, games);
      return additions.length ? [...previous, ...additions] : previous;
    });
  }
  // A successful import resets the preview. Quota errors leave it intact
  // so the user can retry with a smaller selection.
  return <AccountTransfers key={props.account + ":" + current.length} {...props}
    current={current} save={save} undo={undo} />;
}

function AccountTransfers({ it, onGame, current, save, undo }: StudioProps & {
  current: ExternalGame[];
  save: (games: ExternalGame[]) => void;
  undo: (() => void) | null;
}) {
  const { tr, number } = labels(it);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState<ImportSource>("Auto");
  const [error, setError] = useState<ImportError | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function preview(files: File[]) {
    setError(null);
    setBusy(true);
    try {
      const match = steamIndex(Object.values(useGameStore.getState().games));
      setBatch(await readImport(files, source, match));
    } catch (e) {
      setError(e instanceof ImportError ? e : new ImportError("read"));
    } finally { setBusy(false); }
  }
  const limits = number(maxFiles) + tr(" files", " file") + " / " + number(maxBytes / 1024 / 1024) + " MiB / "
    + number(maxRows) + tr(" rows", " righe");
  const messages = {
    read: tr("Choose a readable UTF-8 file.", "Scegli un file leggibile in UTF-8."),
    format: tr("Check the format. CSV and TSV need a Name or Title column.",
      "Controlla il formato. Per CSV e TSV serve una colonna Nome o Titolo."),
    empty: tr("No valid titles found.", "Nessun titolo valido trovato."),
    limit: tr("Import limit exceeded.", "Limite di importazione superato."),
  };

  return <div className="rp-stack rp-transfers">
    {batch ? <Preview batch={batch} it={it} current={current} onCancel={() => setBatch(null)} onAdd={save} /> : <>
      <section className="rp-panel rp-stack">
        <div className="rp-row">
          <h3 className="rp-title">{tr("Import library", "Importa libreria")}</h3>
          {undo && <button className="rp-button" disabled={busy} onClick={undo}>
            <ArrowCounterClockwise size={16} />{tr("Undo import", "Annulla importazione")}
          </button>}
          <label className="rp-row rp-end">{tr("Source", "Origine")}
            <select className="rp-field" value={source} disabled={busy}
              onChange={event => setSource(event.target.value as ImportSource)}>
              {sources.map(value => <option value={value} key={value}>
                {value === "Auto" ? tr("Detect automatically", "Rileva automaticamente") : value === "Epic" ? "Epic Games" : value}
              </option>)}
            </select>
          </label>
          <input hidden ref={picker} type="file" multiple accept=".item,.info,.json,.csv,.tsv,.txt"
            onChange={event => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) void preview(files);
            }} />
          <button className="rp-action" disabled={busy} onClick={() => picker.current?.click()}>
            <Files size={16} />{busy ? tr("Reading…", "Lettura…") : tr("Choose files", "Scegli file")}
          </button>
        </div>
        <div className="rp-row rp-muted">
          <span>Epic (.item), GOG (.info), Playnite, CSV, TSV, JSON, TXT</span>
          <span className="rp-end">{limits}</span>
        </div>
        {error && <div role="alert">{error.file && error.file + " / "}{messages[error.reason]}</div>}
      </section>
      <Library it={it} onGame={onGame} current={current} />
    </>}
  </div>;
}
