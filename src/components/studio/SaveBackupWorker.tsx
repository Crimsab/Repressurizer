import { useEffect } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { useSettingsStore } from "../../stores/settingsStore";
import { startSaveBackups } from "./saveVaultAuto";

export function SaveBackupWorker() {
  const account = useSettingsStore(s => s.setupComplete ? s.steamId64 || s.steamId3 || "local" : "");
  const it = useSettingsStore(s => s.language === "it");
  useEffect(() => {
    if (account && isTauri()) return startSaveBackups(account, it);
  }, [account, it]);
  return null;
}
