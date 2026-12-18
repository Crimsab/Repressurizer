import { useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-shell";
import { useT } from "../../../lib/i18n";
import { runtimeGeneration } from "../../../lib/runtimeGeneration";
import { readSteamFamilyDownload, STEAM_FAMILY_DOWNLOAD_URL } from "../../../lib/steamFamilyDownload";
import type { FamilyLibraryResult } from "../../../lib/tauri";
import { useSettingsStore } from "../../../stores/settingsStore";

interface Props {
  checking: boolean;
  onImport: (result: FamilyLibraryResult) => void;
  setMessage: (message: string) => void;
}

export function SteamFamilyDownload({ checking, onImport, setMessage }: Props) {
  const t = useT();
  const picker = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);

  async function importDownload(file: File) {
    const generation = runtimeGeneration();
    const settings = useSettingsStore.getState();
    setReading(true);
    try {
      const result = await readSteamFamilyDownload(
        file, settings.steamId64, settings.includeSteamFamilyNonGames ?? false,
      );
      if (generation === runtimeGeneration()) onImport(result);
    } catch {
      if (generation === runtimeGeneration()) setMessage(t("settings.family.invalidDownload"));
    } finally {
      setReading(false);
    }
  }

  const button = "btn-press rounded-lg border border-repressurizer-border bg-repressurizer-surface px-3 py-1.5 text-xs font-medium text-repressurizer-text-muted hover:text-repressurizer-text disabled:opacity-40";
  return (
    <>
      <button
        className={button}
        onClick={() => open(STEAM_FAMILY_DOWNLOAD_URL).catch((error) =>
          setMessage(t("settings.family.tokenPageFailed", { error: String(error) }))
        )}
      >
        {t("settings.family.download")}
      </button>
      <button className={button} disabled={checking || reading} onClick={() => picker.current?.click()}>
        {t("settings.family.import")}
      </button>
      <input
        hidden
        type="file"
        ref={picker}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importDownload(file);
        }}
      />
    </>
  );
}
