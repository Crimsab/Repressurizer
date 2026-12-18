import { useEffect, useMemo, useState } from "react";
import { useT } from "../../../lib/i18n";
import { diskConfigError, diskGroups, diskLabels, MB, type DiskConfig } from "../../../lib/diskCategorizer";
import { detectSteam, loadStorageInventory } from "../../../lib/tauri";
import type { StorageInventory } from "../../../lib/types";
import { useGameStore } from "../../../stores/gameStore";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SelectMenu } from "../../ui/SelectMenu";
import { PrefixInput } from "./AutoCategorizeBasicForms";
import { NumberField } from "./AutoCategorizeFormControls";

export async function scanDisks() {
  const path = useSettingsStore.getState().steamPath.trim() || (await detectSteam()).steam_path;
  return loadStorageInventory(path);
}

export function useDiskScan(enabled: boolean) {
  const [inventory, setInventory] = useState<StorageInventory | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setInventory(null);
    setError("");
    if (enabled) {
      // Defer until mount settles so StrictMode doesn't scan twice.
      const timer = setTimeout(() => {
        scanDisks().then(
          value => { if (active) setInventory(value); },
          reason => { if (active) setError(String(reason)); },
        );
      }, 0);
      return () => { active = false; clearTimeout(timer); };
    }
  }, [enabled, attempt]);
  return { inventory, error, rescan: () => setAttempt(n => n + 1) };
}

export function DiskConfigForm({ config, onChange, scan }: {
  config: DiskConfig;
  onChange: (value: DiskConfig) => void;
  scan: ReturnType<typeof useDiskScan>;
}) {
  const t = useT();
  const games = useGameStore(s => s.games);
  const [visible, setVisible] = useState(25);
  const language = useSettingsStore(s => s.language);
  const { inventory, error, rescan } = scan;
  const invalid = inventory && diskConfigError(config, inventory);
  const summary = useMemo(() => {
    if (!inventory || invalid) return null;
    const { groups, uncertain } = diskGroups(config, inventory, games);
    for (const group of groups) group.installs.sort((a, b) => b.totalBytes - a.totalBytes);
    return { groups, partial: !!uncertain || groups.some(g => g.partial) };
  }, [config, games, inventory, invalid]);
  const format = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const size = (bytes: number, partial: boolean) => (partial ? "≥" : "") + format.format(bytes / MB);
  const scanning = !inventory && !error;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <SelectMenu
          className="min-w-0 flex-1"
          label={t("storage.library")}
          ariaLabel={t("storage.library")}
          value={config.libraryPath}
          placeholder={config.libraryPath}
          disabled={!inventory}
          options={[
            { value: "", label: t("storage.allLibraries") },
            ...(inventory ? [...diskLabels(inventory)].map(([value, label]) => ({ value, label, description: value })) : []),
          ]}
          onChange={libraryPath => onChange({ ...config, libraryPath })}
        />
        <button type="button" className="btn-press rounded-lg border border-repressurizer-border px-3 py-2 text-sm" disabled={scanning} onClick={rescan}>
          {scanning ? t("storage.scanning") : t("storage.rescan")}
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <NumberField label={t("auto.disk.min")} value={config.minMB} min={0} onChange={minMB => onChange({ ...config, minMB: Math.max(0, minMB) })} />
        <NumberField label={t("auto.disk.max")} value={config.maxMB} min={0} onChange={maxMB => onChange({ ...config, maxMB: Math.max(0, maxMB) })} />
      </div>
      <PrefixInput value={config.prefix} onChange={prefix => onChange({ ...config, prefix })} />
      {(invalid || error) && <p role="alert" className="text-sm text-repressurizer-danger">{invalid ? t(invalid) : error}</p>}
      {summary?.partial && <p className="text-sm text-repressurizer-text-muted">{t("auto.disk.partial")}</p>}
      {summary && (
        <div className="max-h-60 space-y-3 overflow-auto text-sm">
          {summary.groups.map(group => (
            <section key={group.name}>
              <div className="flex flex-wrap justify-between gap-2 font-medium">
                <span className="break-all">{group.name}</span>
                <span className="tabular-nums">{t("auto.disk.total", { count: group.installs.length, size: size(group.bytes, group.partial) })}</span>
              </div>
              {group.installs.slice(0, visible).map(install => (
                <div key={install.appid} className="flex justify-between gap-3 py-1 text-repressurizer-text-muted">
                  <span className="truncate">{games[install.appid].name}</span>
                  <span className="shrink-0 tabular-nums">{size(install.totalBytes, install.scanTruncated)} MB</span>
                </div>
              ))}
              {group.installs.length > visible && (
                <button type="button" className="text-repressurizer-accent" onClick={() => setVisible(n => n + 100)}>
                  {t("common.more", { count: group.installs.length - visible })}
                </button>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
