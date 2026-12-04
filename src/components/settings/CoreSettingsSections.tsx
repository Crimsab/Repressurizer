import { useMemo, useState } from "react";
import { STORE_REGIONS } from "../../lib/steamRegions";
import { ArrowsLeftRight, Check, Eye, Heart, UserCircle } from "@phosphor-icons/react";
import { useT } from "../../lib/i18n";
import { detectSteam, detectSteamAt, saveCollections } from "../../lib/tauri";
import type { SteamInfo, SteamUser } from "../../lib/types";
import { useCategoryStore } from "../../stores/categoryStore";
import { useGameStore } from "../../stores/gameStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { CountryFlag } from "../ui/CountryFlag";
import { SelectMenu } from "../ui/SelectMenu";
import { ToggleRow } from "./SettingsControls";

interface CoreSettingsSectionsProps {
  gameCount: number;
  section: "overview" | "display" | "currency";
  onAccountSwitched?: () => void;
}

export function CoreSettingsSection({
  gameCount,
  section,
  onAccountSwitched,
}: CoreSettingsSectionsProps) {
  const settings = useSettingsStore();
  const [detectingAccounts, setDetectingAccounts] = useState(false);
  const [detectedSteam, setDetectedSteam] = useState<SteamInfo | null>(null);
  const [accountError, setAccountError] = useState("");
  const [pendingSwitchUser, setPendingSwitchUser] = useState<SteamUser | null>(null);
  const [savingBeforeSwitch, setSavingBeforeSwitch] = useState(false);
  const countryOptions = useMemo(() => {
    const names = new Intl.DisplayNames([settings.language || "en"], { type: "region" });
    return STORE_REGIONS.map((region) => ({
      value: region.countryCode,
      icon: <CountryFlag countryCode={region.countryCode} />,
      label: `${names.of(region.countryCode) ?? region.name} · ${region.currency}`,
      description: region.group?.startsWith("usd_") ? region.group.replace("usd_", "USD · ").toUpperCase() : undefined,
    }))
      .sort((a, b) => a.label.localeCompare(b.label, settings.language));
  }, [settings.language]);
  const t = useT();
  const categoryCount = useCategoryStore((state) => state.collections.length);
  const dynamicCount = useCategoryStore(
    (state) => state.collections.filter((collection) => collection.is_dynamic).length
  );

  const handleLoadAccounts = async () => {
    if (detectedSteam) {
      setDetectedSteam(null);
      setAccountError("");
      return;
    }
    setDetectingAccounts(true);
    setAccountError("");
    try {
      const info = settings.steamPath
        ? await detectSteamAt(settings.steamPath).catch(() => detectSteam())
        : await detectSteam();
      setDetectedSteam(info);
    } catch (e) {
      setAccountError(String(e));
    } finally {
      setDetectingAccounts(false);
    }
  };

  const commitAccountSwitch = (user: SteamUser) => {
    if (!detectedSteam) return;
    settings.setSettings({
      steamPath: detectedSteam.steam_path || settings.steamPath,
      steamId3: user.id3,
      steamId64: user.id64,
      steamPersonaName: user.persona_name || "",
    });
    useGameStore.getState().setGames([]);
    useCategoryStore.getState().setCollections([]);
    setPendingSwitchUser(null);
    setDetectedSteam(null);
    onAccountSwitched?.();
  };

  const handleSelectAccount = (user: SteamUser) => {
    if (!detectedSteam) return;
    if (user.id64 === settings.steamId64 && user.id3 === settings.steamId3) {
      setPendingSwitchUser(null);
      setDetectedSteam(null);
      return;
    }
    if (useCategoryStore.getState().dirty) {
      setAccountError("");
      setPendingSwitchUser(user);
      return;
    }
    commitAccountSwitch(user);
  };

  const handleSaveAndSwitch = async () => {
    if (!pendingSwitchUser || savingBeforeSwitch) return;
    setSavingBeforeSwitch(true);
    setAccountError("");
    try {
      await saveCollections(
        settings.steamPath,
        settings.steamId3,
        useCategoryStore.getState().collections,
      );
      commitAccountSwitch(pendingSwitchUser);
    } catch (e) {
      setAccountError(String(e));
    } finally {
      setSavingBeforeSwitch(false);
    }
  };

  return (
    <>
      {section === "overview" && (
        <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg p-4">
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
                {t("settings.steamPath")}
              </span>
              <p className="mt-1 truncate font-mono text-xs text-repressurizer-text-muted">
                {settings.steamPath}
              </p>
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
                  {t("settings.user")}
                </span>
                <button
                  type="button"
                  onClick={() => { void handleLoadAccounts(); }}
                  disabled={detectingAccounts}
                  className="btn-press inline-flex items-center gap-1 rounded-md border border-repressurizer-border bg-repressurizer-surface px-2 py-0.5 text-[11px] font-medium text-repressurizer-text-muted transition-colors hover:text-repressurizer-text hover:bg-repressurizer-surface-hover disabled:opacity-50"
                >
                  <ArrowsLeftRight size={12} weight="bold" />
                  {t("settings.accountSwitch.action")}
                </button>
              </div>
              <p className="mt-1 truncate font-mono text-xs text-repressurizer-text-muted">
                {settings.steamPersonaName
                  ? `${settings.steamPersonaName} (${settings.steamId3})`
                  : settings.steamId3}
              </p>
            </div>
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
                {t("settings.steamId64")}
              </span>
              <p className="mt-1 font-mono text-xs text-repressurizer-text-muted">
                {settings.steamId64}
              </p>
            </div>
            <div>
              <span className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
                {t("settings.library")}
              </span>
              <p className="mt-1 text-xs text-repressurizer-text-muted">
                {t("statusbar.games", { count: gameCount })},{" "}
                {t("statusbar.categories", { count: categoryCount })} (
                <span className="font-mono tabular-nums">{dynamicCount}</span> dynamic)
              </p>
            </div>
          </div>

          {accountError && (
            <p className="mt-3 text-xs text-repressurizer-danger">{accountError}</p>
          )}

          {detectedSteam && (
            <div className="mt-4 border-t border-repressurizer-border-subtle pt-3">
              {detectedSteam.users.length === 0 ? (
                <p className="text-xs text-repressurizer-text-faint">
                  {t("settings.accountSwitch.none")}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {detectedSteam.users.map((user) => {
                    const isCurrent = user.id64 === settings.steamId64;
                    return (
                      <button
                        key={user.id64}
                        type="button"
                        onClick={() => handleSelectAccount(user)}
                        className={`btn-press flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          isCurrent
                            ? "border-repressurizer-accent/40 bg-repressurizer-accent/10 text-repressurizer-text"
                            : "border-repressurizer-border-subtle bg-repressurizer-surface/60 text-repressurizer-text-muted hover:border-repressurizer-border hover:bg-repressurizer-surface hover:text-repressurizer-text"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <UserCircle size={15} weight="duotone" className="shrink-0 text-repressurizer-accent" />
                          <span className="truncate font-medium text-repressurizer-text">
                            {user.persona_name || user.id3}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-repressurizer-text-faint">
                            {user.id64}
                          </span>
                        </span>
                        {isCurrent && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-repressurizer-accent">
                            <Check size={12} weight="bold" />
                            {t("settings.accountSwitch.current")}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
              {pendingSwitchUser && (
                <div className="mt-3 rounded-lg border border-repressurizer-danger/30 bg-repressurizer-danger/8 p-3">
                  <p className="text-xs leading-relaxed text-repressurizer-text-muted">
                    {t("settings.accountSwitch.unsaved", {
                      name: pendingSwitchUser.persona_name || pendingSwitchUser.id3,
                    })}
                  </p>
                  <div className="mt-2.5 flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={savingBeforeSwitch}
                      onClick={() => setPendingSwitchUser(null)}
                      className="btn-press rounded-lg border border-repressurizer-border bg-repressurizer-surface px-2.5 py-1 text-xs font-medium text-repressurizer-text transition-colors hover:bg-repressurizer-surface-hover disabled:opacity-50"
                    >
                      {t("common.cancel")}
                    </button>
                    <button
                      type="button"
                      disabled={savingBeforeSwitch}
                      onClick={() => commitAccountSwitch(pendingSwitchUser)}
                      className="btn-press rounded-lg border border-repressurizer-danger/40 px-2.5 py-1 text-xs font-medium text-repressurizer-danger transition-colors hover:bg-repressurizer-danger/10 disabled:opacity-50"
                    >
                      {t("settings.accountSwitch.discardAndSwitch")}
                    </button>
                    <button
                      type="button"
                      disabled={savingBeforeSwitch}
                      onClick={() => { void handleSaveAndSwitch(); }}
                      className="btn-press rounded-lg bg-repressurizer-accent px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-repressurizer-accent-hover disabled:opacity-50"
                    >
                      {t("settings.accountSwitch.saveAndSwitch")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {section === "display" && (
        <div className="space-y-3">
          <h3 className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
            {t("settings.display")}
          </h3>
          <ToggleRow
            icon={<Eye size={15} weight="duotone" />}
            label={t("settings.showDynamic")}
            description={t("settings.showDynamic.desc")}
            checked={settings.showDynamicCategories}
            onChange={(value) => settings.setSettings({ showDynamicCategories: value })}
          />
          <ToggleRow
            icon={<Heart size={15} weight="duotone" />}
            label={t("settings.pinFavorites")}
            description={t("settings.pinFavorites.desc")}
            checked={settings.pinFavorites}
            onChange={(value) => settings.setSettings({ pinFavorites: value })}
          />
        </div>
      )}

      {section === "currency" && (
        <div className="space-y-3">
          <h3 className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
            {t("settings.storeCountry")}
          </h3>
          <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg px-4 py-4">
            <p className="max-w-xl text-xs leading-relaxed text-repressurizer-text-muted">
              {t("settings.storeCountry.desc")}
            </p>
            <div className="mt-3">
              <SelectMenu
                ariaLabel={t("settings.storeCountry")}
                value={settings.storeCountryCode}
                onChange={(storeCountryCode) => settings.setSettings({ storeCountryCode })}
                align="right"
                size="sm"
                className="min-w-0"
                buttonClassName="bg-repressurizer-surface"
                searchLabel={t("settings.storeCountry.search")}
                emptyLabel={t("common.noResults")}
                options={countryOptions}
              />
            </div>
            <p className="mt-3 text-xs font-medium text-repressurizer-text">
              {t("settings.storeCurrency", { currency: settings.currency })}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
