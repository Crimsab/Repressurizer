import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowCounterClockwise, Folder, Plus, Lightning, Stack } from "@phosphor-icons/react";
import { useShelves, type ShelvesData } from "./useShelves";
import { folderPath, moveFolder, parentPaths, reorder, ruleResults, type Rule } from "./shelvesModel";
import { preview, stage } from "./arrangeChanges";
import { parseSearchQuery } from "../../lib/search";
import { useToastStore } from "../../stores/toastStore";
import { Cover } from "./Cover";
import type { StudioProps } from "./types";

export function Collections(props: StudioProps & { seed?: string }) {
  const data = useShelves(props.account, props.it);
  const { layout, setLayout, undo, rows } = data;
  const { folders, paths, order } = layout;
  const tr = (it: string, en: string) => (props.it ? it : en);
  const [path, setPath] = useState("");
  const [folder, setFolder] = useState("");
  const [edit, setEdit] = useState<Rule | null>(() => (props.seed ? blank(props.seed) : null));
  const [limit, setLimit] = useState(30);
  function blank(q = ""): Rule {
    return { id: "rule:" + crypto.randomUUID(), name: "", lines: [q], any: false, include: [], exclude: [] };
  }
  const active = order.map((id) => rows.get(id)).filter((r) => !!r);
  const visible = [...active, ...[...rows.values()].filter((r) => !order.includes(r.id))].filter(
    (r) => !folder || paths[r.id] === folder || paths[r.id]?.startsWith(folder + " / "),
  );
  const dest = folderPath(path);
  const changeFolder = (to: string) => {
    const next = folder
      ? moveFolder(layout, folder, to)
      : { ...layout, folders: [...new Set([...folders, ...parentPaths(to)])] };
    setLayout(next);
    setPath("");
    setFolder(to);
  };
  if (edit) return <RuleEditor {...props} data={data} initial={edit} folder={folder} done={() => setEdit(null)} />;
  return (
    <div className="rp-stack">
      <div className="rp-row">
        <button className="rp-action" onClick={() => setEdit(blank(data.raw))}>
          <Plus />
          {tr("Nuova dinamica", "New smart collection")}
        </button>
        {undo && (
          <button
            className="rp-button"
            onClick={() => {
              undo();
              setFolder("");
              setPath("");
            }}
          >
            <ArrowCounterClockwise />
            {tr("Annulla modifica", "Undo change")}
          </button>
        )}
      </div>
      <div className="rp-panel rp-stack">
        <div className="rp-row">
          <Folder size={20} />
          <h3 className="rp-title">{tr("Cartelle locali", "Local folders")}</h3>
          <select
            className="rp-field"
            aria-label={tr("Cartella", "Folder")}
            value={folder}
            onChange={(e) => {
              setFolder(e.target.value);
              setPath(e.target.value);
              setLimit(30);
            }}
          >
            <option value="">{tr("Tutte", "All")}</option>
            {folders.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
        <div className="rp-row">
          <input
            className="rp-field rp-grow"
            aria-label={tr("Percorso cartella", "Folder path")}
            placeholder={tr("Es. Preferiti / Avventura", "e.g. Favorites / Adventure")}
            value={path}
            maxLength={120}
            onChange={(e) => setPath(e.target.value)}
          />
          <button
            className="rp-button"
            disabled={!dest || folders.includes(dest) || (!!folder && dest.startsWith(folder + " / "))}
            onClick={() => changeFolder(dest)}
          >
            {folder ? tr("Rinomina", "Rename") : tr("Crea cartella", "Create folder")}
          </button>
          {folder && (
            <button className="rp-button" onClick={() => changeFolder("")}>
              {tr("Sciogli cartella", "Ungroup folder")}
            </button>
          )}
        </div>
      </div>
      <h3 className="rp-title">{tr("Scaffali visibili e raccolte", "Visible shelves and collections")}</h3>
      <div className="rp-list">
        {visible.slice(0, limit).map((row) => {
          const rule = layout.rules.find((r) => r.id === row.id);
          const pos = order.indexOf(row.id);
          const fixed = !rule && !row.id.startsWith("steam:");
          return (
            <div className="rp-row" key={row.id}>
              <label className="rp-row rp-grow">
                <input
                  type="checkbox"
                  checked={pos !== -1}
                  onChange={() =>
                    setLayout({
                      ...layout,
                      order: pos < 0 ? [...order, row.id] : order.filter((id) => id !== row.id),
                    })
                  }
                />
                {rule ? <Lightning /> : <Stack />}
                {row.name} <span className="rp-muted">{row.games.length}</span>
              </label>
              {rule && (
                <button className="rp-button" onClick={() => setEdit(rule)}>
                  {tr("Regole", "Rules")}
                </button>
              )}
              {!fixed && (
                <select
                  className="rp-field"
                  aria-label={tr("Sposta", "Move") + " " + row.name}
                  value={paths[row.id] || ""}
                  onChange={(e) => setLayout({ ...layout, paths: { ...paths, [row.id]: e.target.value } })}
                >
                  <option value="">{tr("Senza cartella", "Unfiled")}</option>
                  {folders.map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
              )}
              {pos >= 0 &&
                [-1, 1].map((n) => (
                  <button
                    key={n}
                    className="rp-button"
                    disabled={pos + n < 0 || pos + n >= order.length}
                    aria-label={
                      (n < 0 ? tr("Sposta su", "Move up") : tr("Sposta giù", "Move down")) + " " + row.name
                    }
                    onClick={() => setLayout({ ...layout, order: reorder(order, row.id, n) })}
                  >
                    {n < 0 ? <ArrowUp /> : <ArrowDown />}
                  </button>
                ))}
            </div>
          );
        })}
      </div>
      {visible.length > limit && (
        <button className="rp-button" onClick={() => setLimit(limit + 30)}>
          {tr("Altre raccolte", "More collections")}
        </button>
      )}
      {folder && !visible.length && (
        <p className="rp-empty">
          {tr(
            "Seleziona Tutte per assegnare una raccolta a questa cartella.",
            "Select All to move a collection into this folder.",
          )}
        </p>
      )}
    </div>
  );
}

function RuleEditor({
  it,
  initial,
  data,
  folder,
  done,
  onGame,
}: StudioProps & { initial: Rule; data: ShelvesData; folder: string; done: () => void }) {
  const tr = (a: string, b: string) => (it ? a : b);
  const [rule, set] = useState(initial);
  const [showAll, toggle] = useState(false);
  const [limit, more] = useState(16);
  const [snapshot, snapshotName] = useState<string | null>(null);
  const { list, match, layout, setLayout } = data;
  const results = useMemo(() => ruleResults(list, rule, match), [list, match, rule]);
  const existing = layout.rules.some((r) => r.id === rule.id);
  const invalid =
    !rule.name.trim() ||
    !rule.lines.some((s) => s.trim()) ||
    rule.lines.some((s) => parseSearchQuery(s).invalidRegex) ||
    layout.rules.some((r) => r.id !== rule.id && r.name.toLowerCase() === rule.name.trim().toLowerCase());
  function commit(remove = false) {
    const rules = layout.rules.filter((r) => r.id !== rule.id),
      paths = { ...layout.paths };
    if (!remove) {
      rules.push({ ...rule, name: rule.name.trim() });
      if (!existing) paths[rule.id] = folder;
    } else delete paths[rule.id];
    const order = remove
      ? layout.order.filter((i) => i !== rule.id)
      : existing
        ? layout.order
        : [rule.id, ...layout.order];
    setLayout({ ...layout, paths, rules, order });
    done();
  }
  function makeCopy() {
    const review = preview({ kind: "create", name: snapshot!.trim(), ids: results.map((g) => g.appid) });
    if (review && stage(review)) {
      snapshotName(null);
      useToastStore.getState().success(tr("Copia pronta nella libreria", "Copy staged in library"));
    } else
      useToastStore
        .getState()
        .error(tr("Controlla il nome e i giochi inclusi", "Check the name and included games"));
  }
  return (
    <div className="rp-stack">
      <div className="rp-panel rp-stack">
        <div className="rp-row">
          <input
            className="rp-field rp-grow"
            aria-label={tr("Nome raccolta", "Collection name")}
            maxLength={90}
            placeholder={tr("Nome raccolta", "Collection name")}
            value={rule.name}
            onChange={(e) => set({ ...rule, name: e.target.value })}
          />
          <select
            className="rp-field"
            aria-label={tr("Condizioni", "Conditions")}
            value={String(rule.any)}
            onChange={(e) => set({ ...rule, any: e.target.value === "true" })}
          >
            <option value="false">{tr("Tutte le condizioni", "All conditions")}</option>
            <option value="true">{tr("Almeno una", "Any condition")}</option>
          </select>
        </div>
        <label className="rp-stack">
          {tr("Una ricerca per riga", "One search per line")}
          <textarea
            className="rp-field"
            rows={3}
            maxLength={1000}
            placeholder={"genre:RPG\nhltb:<10"}
            value={rule.lines.join("\n")}
            onChange={(e) => set({ ...rule, lines: e.target.value.split("\n") })}
          />
        </label>
        <div className="rp-row">
          <button className="rp-action" disabled={invalid} onClick={() => commit()}>
            {tr("Salva dinamica", "Save smart collection")}
          </button>
          <button className="rp-button" onClick={done}>
            {tr("Annulla", "Cancel")}
          </button>
          {existing && (
            <button className="rp-button" onClick={() => commit(true)}>
              {tr("Elimina regola", "Delete rule")}
            </button>
          )}
          <button className="rp-button rp-end" disabled={!results.length} onClick={() => snapshotName(rule.name)}>
            {tr("Crea copia statica", "Create static copy")}
          </button>
        </div>
        {snapshot !== null && (
          <div className="rp-row">
            <input
              className="rp-field"
              value={snapshot}
              aria-label={tr("Nome copia", "Copy name")}
              onChange={(e) => snapshotName(e.target.value)}
            />
            <button className="rp-button" disabled={!snapshot.trim() || !results.length} onClick={makeCopy}>
              {tr("Prepara in libreria", "Stage in library")} (+{results.length})
            </button>
            <button className="rp-button" onClick={() => snapshotName(null)}>
              {tr("Chiudi", "Close")}
            </button>
          </div>
        )}
      </div>
      <div className="rp-row">
        <h3 className="rp-title">
          {tr("Anteprima", "Preview")} · {results.length} / {list.length}
        </h3>
        <label className="rp-row rp-end">
          <input type="checkbox" checked={showAll} onChange={() => toggle(!showAll)} />
          {tr("Mostra anche gli esclusi", "Also show excluded")}
        </label>
      </div>
      <div className="rp-list">
        {(showAll ? list : results).slice(0, limit).map((g) => (
          <div className="rp-row" key={g.appid}>
            <button className="rp-row rp-grow" onClick={() => onGame(g.appid)}>
              <span className="rp-mini">
                <Cover id={g.appid} name={g.name} />
              </span>
              {g.name}
            </button>
            <select
              className="rp-field"
              aria-label={g.name}
              value={
                rule.include.includes(g.appid) ? "include" : rule.exclude.includes(g.appid) ? "exclude" : "auto"
              }
              onChange={(e) => {
                const include = rule.include.filter((i) => i !== g.appid),
                  exclude = rule.exclude.filter((i) => i !== g.appid);
                if (e.target.value === "include") include.push(g.appid);
                if (e.target.value === "exclude") exclude.push(g.appid);
                set({ ...rule, include, exclude });
              }}
            >
              <option value="auto">{tr("Segui regola", "Follow rule")}</option>
              <option value="include">{tr("Includi sempre", "Always include")}</option>
              <option value="exclude">{tr("Escludi sempre", "Always exclude")}</option>
            </select>
          </div>
        ))}
      </div>
      {limit < (showAll ? list : results).length && (
        <button className="rp-button" onClick={() => more(limit + 16)}>
          {tr("Altri giochi", "More games")}
        </button>
      )}
    </div>
  );
}
