import { useEffect, useState } from "react";
import { Key, Tag } from "@phosphor-icons/react";
import { open as openPath } from "@tauri-apps/plugin-shell";
import { useT } from "../../lib/i18n";
import { useSettingsStore } from "../../stores/settingsStore";
import { useGgDealsStore } from "../../stores/ggDealsStore";
import { ggDealsRegionForCountry } from "../../lib/ggDeals";
import { ToggleRow } from "./SettingsControls";

export function GgDealsSettingsSection({
  onCountry,
  onSaved,
  showHeading = true,
}: {
  onCountry: () => void;
  onSaved: (message: string) => void;
  showHeading?: boolean;
}) {
  const t = useT();
  const country = useSettingsStore((state) => state.storeCountryCode);
  const [linkFailed, setLinkFailed] = useState(false);
  const enabled = useSettingsStore((state) => state.ggDealsEnabled);
  const savedApiKey = useSettingsStore((state) => state.ggDealsApiKey);
  const setSettings = useSettingsStore((state) => state.setSettings);
  const [apiKey, setApiKey] = useState(savedApiKey);

  useEffect(() => setApiKey(savedApiKey), [savedApiKey]);

  const saveApiKey = () => {
    const trimmed = apiKey.trim();
    if (trimmed === savedApiKey) return;
    setSettings({ ggDealsApiKey: trimmed });
    useGgDealsStore.getState().clear();
    onSaved(trimmed ? t("settings.ggDeals.saved") : t("settings.integration.keyRemoved"));
  };

  return (
    <div className="space-y-3">
      {showHeading && (
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-repressurizer-text-faint">
          GG.deals
        </h3>
      )}
      <ToggleRow
        icon={<Tag size={15} weight="duotone" />}
        label={t("settings.ggDeals.enabled")}
        description={t("settings.ggDeals.enabled.desc")}
        checked={enabled}
        onChange={(ggDealsEnabled) => setSettings({ ggDealsEnabled })}
      />

      {(enabled || Boolean(savedApiKey)) && (
        <div className="space-y-3">
          {enabled && !ggDealsRegionForCountry(country) && (
            <p role="status" className="text-xs text-repressurizer-text-muted">
              {t("settings.ggDeals.unsupportedRegion")}{" "}
              <button type="button" className="focus-ring text-repressurizer-accent hover:underline" onClick={onCountry}>
                {t("settings.storeCountry")} {country}
              </button>
            </p>
          )}
          <div>
            <label className="mb-1.5 block text-xs text-repressurizer-text-muted" htmlFor="gg-deals-api-key">
              {t("settings.ggDeals.apiKey")}
            </label>
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1">
                <Key size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-repressurizer-text-faint" />
                <input
                  id="gg-deals-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(event) => setApiKey(event.target.value)}
                  autoComplete="off"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && apiKey.trim() && !event.nativeEvent.isComposing) saveApiKey();
                  }}
                  className="h-10 w-full rounded-lg border border-repressurizer-border bg-repressurizer-surface pl-9 pr-3 text-base sm:text-sm text-repressurizer-text transition-colors focus:border-repressurizer-accent focus-ring"
                />
              </div>
              <button
                type="button"
                disabled={apiKey.trim() === savedApiKey}
                onClick={saveApiKey}
                className="btn-press disabled:opacity-50 h-10 shrink-0 rounded-lg bg-repressurizer-accent px-4 text-sm font-medium text-white transition-colors hover:bg-repressurizer-accent-hover"
              >
                {apiKey.trim() || !savedApiKey ? t("settings.apiKey.save") : t("common.delete")}
              </button>
            </div>
          </div>
          {apiKey.trim() !== savedApiKey && (
            <p role="status" className="text-xs text-repressurizer-text-muted">{t("statusbar.unsaved")}</p>
          )}
          <p className="text-xs leading-relaxed text-repressurizer-text-muted">
            {t("settings.ggDeals.terms")}
          </p>
          <button
            type="button"
            onClick={() => {
              setLinkFailed(false);
              void openPath("https://gg.deals/api/").catch(() => setLinkFailed(true));
            }}
            className="text-xs font-medium text-repressurizer-accent transition-colors hover:text-repressurizer-accent-hover"
          >
            {t("settings.ggDeals.getKey")}
          </button>
          {linkFailed && <p role="alert" className="text-xs text-repressurizer-danger">{t("settings.integration.openFailed")}</p>}
        </div>
      )}
    </div>
  );
}
