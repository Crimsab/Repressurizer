import { useMemo, useRef, useState, type ComponentProps } from "react";
import { ArrowCounterClockwise, DownloadSimple, FileArrowUp, FolderOpen, ShieldCheck } from "@phosphor-icons/react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useGameStore } from "../../stores/gameStore";
import { SelectMenu } from "../ui/SelectMenu";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";
import { useLocal } from "./useLocal";
import { downloadSave, packSaves, unpackSaves, type ManualSave } from "./saveVaultPortable";

type Snapshot = { id: string; created: number; safety: boolean; count: number; bytes: number };
type Preview = { id: string; token: string; add: string[]; replace: string[]; remove: string[] };
type Vault = { storage: string; session: string; folder: string; history: Snapshot[]; damaged: number; preview: Preview | null };
type Request = { action: "choose" | "backup" | "refresh" } | { action: "preview"; id: string } | { action: "restore"; token: string };
type VaultProps = Pick<StudioProps, "account" | "it"> & { game: number };
const labels = (it: boolean) => (en: string, itText: string) => it ? itText : en;
const locale = (it: boolean) => it ? "it-IT" : "en-US";
const date = (ms: number, it: boolean) => new Date(ms).toLocaleString(locale(it), { dateStyle: "medium", timeStyle: "medium" });
function size(bytes: number, it: boolean) {
  const scale = bytes < 1024 ? 0 : bytes < 1048576 ? 1 : 2;
  const amount = new Intl.NumberFormat(locale(it), { maximumFractionDigits: 1 }).format(bytes / (1024 ** scale));
  return amount + " " + ["B", "KiB", "MiB"][scale];
}

function message(error: unknown, it: boolean) {
  const tr = labels(it);
  switch (error instanceof Error ? error.message : error) {
    case "unsafe": return tr("Check for links, duplicate names or unsafe paths.", "Controlla se ci sono collegamenti, nomi duplicati o percorsi non validi.");
    case "wrongGame": return tr("Choose the game this backup belongs to.", "Seleziona il gioco a cui appartiene la copia.");
    case "changed": return tr("Saves changed. Review the files again.", "I salvataggi sono cambiati. Riapri l’anteprima.");
    case "session": return tr("Choose the save folder again.", "Seleziona di nuovo la cartella dei salvataggi.");
    case "empty": return tr("The folder is empty. Choose a folder with saves.", "Cartella vuota. Seleziona una cartella con salvataggi.");
    case "corrupt": return tr("Verification failed. Choose another backup.", "Verifica non riuscita. Scegli un’altra copia.");
    case "interrupted": return tr("Restore interrupted. Review the safety copy to recover your files.", "Ripristino interrotto. Apri la copia di sicurezza per recuperare i file.");
    case "busy": return tr("Another operation is in progress. Try again shortly.", "Operazione in corso. Riprova tra poco.");
    case "limit": return tr("Choose a smaller folder. Limit of 1,024 files, 12 levels and 64 MiB.", "Scegli una cartella più piccola. Massimo 1.024 file, 12 livelli e 64 MiB.");
    case "full": return tr("Move older copies out of the backup folder to free up space.", "Sposta le copie più vecchie fuori dalla cartella delle copie per liberare spazio.");
    case "manualLimit": return tr("Choose up to 128 files totaling 16 MiB or less.", "Scegli fino a 128 file per un massimo di 16 MiB.");
    case "crypto": return tr("Open the preview on localhost or HTTPS for SHA-256 verification.", "Apri l’anteprima su localhost o HTTPS per la verifica SHA-256.");
    default: return tr("Could not access the files. Check permissions and disk space.", "Accesso ai file non riuscito. Controlla permessi e spazio su disco.");
  }
}

type VaultButtonProps = Omit<ComponentProps<"button">, "className" | "type"> & {
  primary?: boolean;
  end?: boolean;
  artwork?: boolean;
};

function VaultButton({ primary, end, artwork, ...props }: VaultButtonProps) {
  const style = artwork ? "w-28 shrink-0 overflow-hidden rounded-md aspect-[460/215]" : primary ? "rp-action" : "rp-button";
  return <button type="button" className={style + (end ? " rp-end" : "")} {...props}/>;
}

export function SaveVault({ account, it, demo, onGame }: StudioProps) {
  const tr = labels(it);
  const games = useGameStore(state => state.games);
  const [picked, setPicked] = useLocal<number>(account, "save-game", 0);
  const sorted = useMemo(() => Object.values(games).filter(g => g.appid > 0)
    .sort((a, b) => b.rtime_last_played - a.rtime_last_played || a.name.localeCompare(b.name, locale(it))), [games, it]);
  const options = useMemo(() => sorted.map(g => ({ value: String(g.appid), label: g.name })), [sorted]);
  const game = games[picked]?.appid > 0 ? games[picked] : sorted[0];
  if (!game) return <p className="rp-empty">{tr("Add a game to your library to back up its saves.", "Aggiungi un gioco alla libreria per creare una copia dei salvataggi.")}</p>;
  const native = !demo && isTauri();
  const key = JSON.stringify([account, game.appid]);
  return <div className="rp-stack">
    <div className="rp-row flex-wrap">
      <VaultButton artwork
        onClick={() => onGame(game.appid)} aria-label={tr(`View ${game.name}`, `Apri ${game.name}`)}>
        <Cover id={game.appid} name={game.name}/>
      </VaultButton>
      <SelectMenu className="min-w-0 flex-1 basis-52" label={tr("Game", "Gioco")} key={key}
        options={options} value={String(game.appid)} onChange={value => setPicked(Number(value))}
        searchLabel={tr("Title or ID", "Titolo o ID")} emptyLabel={tr("No matches", "Nessun risultato")}/>
    </div>
    {native ? <LocalVault key={key} account={account} game={game.appid} it={it}/> : <Portable key={key} game={game.appid} it={it}/>}
  </div>;
}

function Portable({ game, it }: Omit<VaultProps, "account">) {
  const tr = labels(it);
  const input = useRef<HTMLInputElement>(null);
  const backup = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ManualSave[]>([]);
  const [bundle, setBundle] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load(selected: File[], recover: boolean) {
    if (!selected.length) return;
    setBusy(true); setError(""); setFiles([]); setBundle(null);
    try {
      if (recover) setFiles(await unpackSaves(game, selected[0]));
      else {
        const archive = await packSaves(game, selected);
        setFiles(await unpackSaves(game, archive));
        setBundle(archive);
      }
    } catch (e) { setError(message(e, it)); }
    finally { setBusy(false); }
  }
  return <section className="rp-panel rp-stack" aria-busy={busy}>
    <h3 className="rp-title">{tr("Portable backup", "Copia portatile")}</h3>
    <p className="rp-muted">{tr("Browser mode saves individual files in a .rpsave download. To restore, download the files and move them into the game folder yourself.",
      "Nel browser puoi raccogliere singoli file in una copia .rpsave. Per ripristinarli, scarica i file e spostali nella cartella del gioco.")}</p>
    <div className="rp-row flex-wrap">
      <input hidden ref={input} type="file" multiple onChange={e => { void load(Array.from(e.target.files ?? []), false); e.target.value = ""; }}/>
      <input hidden ref={backup} type="file" accept=".rpsave" onChange={e => { void load(Array.from(e.target.files ?? []), true); e.target.value = ""; }}/>
      <VaultButton primary={!files.length} disabled={busy} onClick={() => input.current?.click()}>
        <FolderOpen aria-hidden size={16}/>{tr("Choose save files", "Scegli salvataggi")}
      </VaultButton>
      <VaultButton disabled={busy} onClick={() => backup.current?.click()}>
        <FileArrowUp aria-hidden size={16}/>{tr("Open backup", "Apri copia")}
      </VaultButton>
      <span className="rp-muted">{tr("Up to 128 files · 16 MiB", "Fino a 128 file · 16 MiB")}</span>
    </div>
    {error && <p role="alert">{error}</p>}
    {busy && <p role="status">{tr("Verifying files…", "Verifica dei file…")}</p>}
    {!!files.length && <>
      <div className="rp-row flex-wrap">
        <span role="status" className="rp-row"><ShieldCheck aria-hidden size={18}/>{tr("SHA-256 verified", "SHA-256 verificato")}</span>
        {bundle && <VaultButton primary end onClick={() => downloadSave(`saves-${game}-${Date.now()}.rpsave`, bundle)}>
          <DownloadSimple aria-hidden size={16}/>{tr("Download backup", "Scarica copia")}
        </VaultButton>}
      </div>
      <ul className="rp-list">{files.map(({ name, data }) => <li key={name} className="rp-row flex-wrap">
        <span className="break-all">{name}</span><span className="rp-muted rp-end whitespace-nowrap">{size(data.size, it)}</span>
        {!bundle && <VaultButton onClick={() => downloadSave(name, data)}
          aria-label={tr(`Download ${name}`, `Scarica ${name}`)}><DownloadSimple aria-hidden size={16}/>{tr("Download", "Scarica")}</VaultButton>}
      </li>)}</ul>
    </>}
  </section>;
}

function LocalVault({ account, game, it }: VaultProps) {
  const tr = labels(it);
  const [view, setView] = useState<Vault | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const preview = view?.preview;
  const selected = view?.history.find(item => item.id === preview?.id);
  const groups = preview ? [
    [tr("Create", "Da creare"), preview.add],
    [tr("Replace", "Da sostituire"), preview.replace],
    [tr("Delete", "Da eliminare"), preview.remove],
  ] as const : [];
  const changed = groups.some(([, paths]) => paths.length);
  async function run(request: Request) {
    const call = (action: Request) => invoke<Vault | null>("save_vault", { account, game, session: view?.session ?? null, request: action, it });
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await call(request);
      if (!result) return;
      setView(result);
      if (request.action === "backup") setStatus(tr("Backup verified and saved.", "Copia verificata e salvata."));
      if (request.action === "restore" && result.history.length > (view?.history.length ?? 0)) {
        setStatus(tr("Restored. To undo, preview the latest safety copy.", "Ripristino completato. Per annullarlo, apri l’ultima copia di sicurezza."));
      }
    } catch (e) {
      setError(message(e, it));
      if (view && request.action !== "choose") {
        setView(await call({ action: "refresh" }).catch(() => null));
      }
    } finally { setBusy(false); }
  }
  return <div className="rp-stack" aria-busy={busy}>
    <section className="rp-panel rp-stack">
      <div className="rp-row flex-wrap">
        <h3 className="rp-title">{tr("Save folder", "Cartella dei salvataggi")}</h3>
        <VaultButton primary={!view} end disabled={busy} onClick={() => void run({ action: "choose" })}>
          <FolderOpen aria-hidden size={16}/>{view ? tr("Change folder", "Cambia cartella") : tr("Choose folder", "Scegli cartella")}
        </VaultButton>
        {view && !preview && <VaultButton primary disabled={busy} onClick={() => void run({ action: "backup" })}>
          <ShieldCheck aria-hidden size={16}/>{tr("Create backup", "Crea copia")}
        </VaultButton>}
      </div>
      {view && <p className="break-all">{view.folder}</p>}
      <p className="rp-muted">{tr("Choose only this game’s saves. Close the game and pause cloud sync first. Up to 1,024 files and 64 MiB per backup.",
        "Seleziona solo i salvataggi di questo gioco. Prima chiudi il gioco e sospendi la sincronizzazione cloud. Massimo 1.024 file e 64 MiB per copia.")}</p>
    </section>
    {error && <p role="alert">{error}</p>}
    {(busy || status) && <p role="status">{busy ? tr("Working…", "Operazione in corso…") : status}</p>}
    {!!view?.damaged && <p role="alert">{tr("Some backups could not be read.", "Alcune copie non sono leggibili.")}</p>}
    {preview && selected ? <section className="rp-panel rp-stack">
      <h3 className="rp-title">{tr("Restore preview", "Anteprima ripristino")} · {date(selected.created, it)}</h3>
      {changed ? <>
        <p>{tr("A safety copy will be saved before these changes.", "Prima delle modifiche verrà salvata una copia di sicurezza.")}</p>
        <div className="rp-stack max-h-72 overflow-auto">
          {groups.map(([label, paths]) => !!paths.length && <div key={label}>
            <strong>{label} · {paths.length.toLocaleString(locale(it))}</strong>
            <ul>{paths.map(path => <li className="rp-muted break-all" key={path}>{path}</li>)}</ul>
          </div>)}
        </div>
      </> : <p>{tr("All files already match.", "Tutti i file corrispondono già.")}</p>}
      <div className="rp-row flex-wrap">
        <VaultButton disabled={busy} onClick={() => setView({ ...view, preview: null })}>{tr("Back to backups", "Torna alle copie")}</VaultButton>
        {changed && <VaultButton primary end disabled={busy} onClick={() => void run({ action: "restore", token: preview.token })}>
          <ArrowCounterClockwise aria-hidden size={16}/>{tr("Restore backup", "Ripristina copia")}
        </VaultButton>}
      </div>
    </section> : view && <section className="rp-panel rp-stack">
      <h3 className="rp-title">{tr("Backups on this device", "Copie su questo dispositivo")}</h3>
      <details className="rp-muted"><summary className="cursor-pointer">{tr("Backup folder", "Cartella delle copie")}</summary><p className="break-all">{view.storage}</p></details>
      {!view.history.length && <p className="rp-muted">{tr("No backups for this folder yet.", "Nessuna copia per questa cartella.")}</p>}
      <ul className="rp-list">{view.history.map(item => <li key={item.id} className="rp-row flex-wrap">
        <span>{date(item.created, it)}</span>
        {item.safety && <strong>{tr("Safety copy", "Copia di sicurezza")}</strong>}
        <span className="rp-muted">{tr("Files", "File")} {item.count.toLocaleString(locale(it))} · {size(item.bytes, it)}</span>
        <VaultButton end disabled={busy} onClick={() => void run({ action: "preview", id: item.id })}>{tr("Preview restore", "Anteprima ripristino")}</VaultButton>
      </li>)}</ul>
    </section>}
  </div>;
}
