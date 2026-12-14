import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-shell";
import type { Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import {
  ArrowCounterClockwise,
  ArrowSquareOut,
  CheckCircle,
  CloudArrowDown,
  Warning,
  X,
} from "@phosphor-icons/react";
import { changelogEntries } from "../../lib/changelog";
import { useT } from "../../lib/i18n";
import { getStartupContext, type StartupContext } from "../../lib/tauri";
import {
  checkForAppUpdate,
  manualUpdateMessageKey,
  shouldAllowStableReturn,
  type UpdateChannel,
} from "../../lib/updater";
import { useSettingsStore } from "../../stores/settingsStore";
import { SelectMenu } from "../ui/SelectMenu";
import { localPreview } from "./integrationStatus";
import { ChangelogPanel } from "./data/SettingsDataPanels";

const UPDATE_CHECK_INTERVAL_OPTIONS = [6, 12, 24, 72, 168] as const;

interface PortableUpdateInfo {
  version: string;
  url: string;
  sha256: string;
}

interface AboutSettingsSectionsProps {
  isSectionVisible: (id: string) => boolean;
  onReset: () => void;
}

export function AboutSettingsSections({
  isSectionVisible,
  onReset,
}: AboutSettingsSectionsProps) {
  const settings = useSettingsStore();
  const t = useT();
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<Update | null>(null);
  const [portableUpdate, setPortableUpdate] = useState<PortableUpdateInfo | null>(null);
  const [installingPortable, setInstallingPortable] = useState(false);
  const [startupContext, setStartupContext] = useState<StartupContext | null>(null);
  const [updateMessage, setUpdateMessage] = useState<{
    text: string;
    tone: "success" | "error";
  } | null>(null);

  useEffect(() => {
    if (!updateMessage) return;
    const timer = window.setTimeout(() => setUpdateMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [updateMessage]);

  useEffect(() => {
    if (localPreview) return;
    let cancelled = false;
    void getStartupContext()
      .then((context) => {
        if (!cancelled) setStartupContext(context);
      })
      .catch(() => {
        if (!cancelled) {
          setStartupContext({
            launchedFromAutostart: false,
            mainWindowCreated: true,
            updaterKind: "unsupported",
            updaterCanInstall: false,
            updaterTarget: null,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const updaterCanInstall = !localPreview && Boolean(startupContext?.updaterCanInstall && startupContext.updaterTarget);
  const isPortable = startupContext?.updaterKind === "windows-portable";
  const updateChannel: UpdateChannel = settings.updateChannel ?? "stable";

  const handleCheckUpdates = async () => {
    if (localPreview) return;
    setCheckingUpdates(true);
    setAvailableUpdate(null);
    setPortableUpdate(null);
    setUpdateMessage(null);
    try {
      if (isPortable) {
        const info = await invoke<PortableUpdateInfo | null>("portable_update_check", {
          currentVersion: __APP_VERSION__,
        });
        setPortableUpdate(info);
        setUpdateMessage({
          text: info
            ? t("settings.updates.available", { version: info.version })
            : t("settings.updates.current"),
          tone: "success",
        });
        return;
      }
      if (!startupContext?.updaterTarget) {
        throw new Error(t("settings.updates.targetUnavailable"));
      }
      const update = await checkForAppUpdate(startupContext.updaterTarget, updateChannel);
      setAvailableUpdate(update);
      setUpdateMessage({
        text: update
          ? t("settings.updates.available", { version: update.version })
          : t("settings.updates.current"),
        tone: "success",
      });
    } catch (error) {
      setUpdateMessage({
        text: t("settings.updates.checkFailed", { error: String(error) }),
        tone: "error",
      });
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleInstallUpdate = async () => {
    if (localPreview || !availableUpdate) return;
    setInstallingUpdate(true);
    setUpdateMessage(null);
    try {
      await availableUpdate.downloadAndInstall();
      await relaunch();
    } catch (error) {
      setUpdateMessage({
        text: t("settings.updates.installFailed", { error: String(error) }),
        tone: "error",
      });
      setInstallingUpdate(false);
    }
  };

  const handlePortableInstall = async () => {
    if (localPreview || !portableUpdate) return;
    setInstallingPortable(true);
    setUpdateMessage(null);
    try {
      await invoke("portable_update_download", {
        url: portableUpdate.url,
        expectedSha256: portableUpdate.sha256,
      });
      setUpdateMessage({
        text: t("settings.updates.portable.downloading"),
        tone: "success",
      });
      await invoke("portable_update_apply");
    } catch (error) {
      setUpdateMessage({
        text: t("settings.updates.installFailed", { error: String(error) }),
        tone: "error",
      });
      setInstallingPortable(false);
    }
  };

  return (
    <>
      {isSectionVisible("updates") && (
        <div className="rounded-xl border border-repressurizer-border-subtle bg-repressurizer-bg px-4 py-3">
          <p className="flex flex-wrap items-center gap-2 font-medium text-repressurizer-text">
            <span>Repressurizer v{__APP_DISPLAY_VERSION__}</span>
            {__APP_CHANNEL__ === "preview" && (
              <span className="rounded-md border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                Preview
              </span>
            )}
            {__APP_CHANNEL__ !== "preview" && /-beta\.\d+$/.test(__APP_VERSION__) && (
              <span className="rounded-md border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                Beta
              </span>
            )}
          </p>
          {localPreview ? (
            <p role="note" className="mt-2 text-sm text-repressurizer-text-muted">{t("settings.preview.updates")}</p>
          ) : !startupContext ? null : updaterCanInstall || isPortable ? (
            <button
              onClick={handleCheckUpdates}
              disabled={checkingUpdates || installingUpdate || installingPortable}
              className="btn-press mt-3 flex w-full items-start gap-3 rounded-lg border border-repressurizer-border-subtle bg-repressurizer-surface/50 px-3 py-2.5 text-left transition-colors hover:border-repressurizer-border disabled:opacity-50"
            >
              <CloudArrowDown
                size={16}
                weight="duotone"
                className="mt-0.5 text-repressurizer-accent"
              />
              <span>
                <span className="block text-sm text-repressurizer-text">
                  {checkingUpdates
                    ? t("settings.updates.checking")
                    : t("settings.updates.check")}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-repressurizer-text-faint">
                  {t("settings.updates.desc", {
                    channel: t(
                      __APP_CHANNEL__ === "preview"
                        ? "settings.updates.channel.preview"
                        : `settings.updates.channel.${updateChannel}`
                    ),
                  })}
                </span>
              </span>
            </button>
          ) : (
            <div
              role="note"
              className="mt-3 flex items-start gap-3 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2.5"
            >
              <Warning size={16} weight="duotone" className="mt-0.5 shrink-0 text-amber-300" />
              <div className="min-w-0 flex-1">
                <p className="text-xs leading-relaxed text-repressurizer-text-muted">
                  {t(manualUpdateMessageKey(startupContext?.updaterKind ?? "unsupported"))}
                </p>
                <button
                  type="button"
                  onClick={() => void open("https://github.com/Crimsab/Repressurizer/releases")}
                  className="btn-press mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-repressurizer-accent transition-colors hover:text-repressurizer-accent-hover"
                >
                  {t("settings.updates.manual.openReleases")}
                  <ArrowSquareOut size={13} weight="bold" />
                </button>
              </div>
            </div>
          )}
          {updaterCanInstall && availableUpdate && (
            <button
              onClick={handleInstallUpdate}
              disabled={installingUpdate}
              className="btn-press mt-3 w-full rounded-lg bg-repressurizer-accent px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-repressurizer-accent-hover disabled:opacity-50"
            >
              {installingUpdate
                ? t("settings.updates.installing")
                : t("settings.updates.install", { version: availableUpdate.version })}
            </button>
          )}
          {isPortable && portableUpdate && (
            <button
              onClick={handlePortableInstall}
              disabled={installingPortable}
              className="btn-press mt-3 w-full rounded-lg bg-repressurizer-accent px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-repressurizer-accent-hover disabled:opacity-50"
            >
              {installingPortable
                ? t("settings.updates.portable.downloading")
                : t("settings.updates.portable.install", { version: portableUpdate.version })}
            </button>
          )}
          {updateMessage && (
            <div
              className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                updateMessage.tone === "error"
                  ? "border-repressurizer-danger/20 bg-repressurizer-danger/8 text-repressurizer-danger"
                  : "border-repressurizer-success/20 bg-repressurizer-success/8 text-repressurizer-success"
              }`}
            >
              {updateMessage.tone === "error" ? (
                <Warning size={14} weight="fill" className="mt-0.5 shrink-0" />
              ) : (
                <CheckCircle size={14} weight="fill" className="mt-0.5 shrink-0" />
              )}
              <p className="min-w-0 flex-1 leading-relaxed">{updateMessage.text}</p>
              <button
                type="button"
                onClick={() => setUpdateMessage(null)}
                aria-label={t("settings.message.dismiss")}
                className="btn-press -mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-current opacity-60 transition-opacity hover:bg-white/5 hover:opacity-100"
              >
                <X size={12} weight="bold" />
              </button>
            </div>
          )}
          {updaterCanInstall && __APP_CHANNEL__ !== "preview" && (
            <div className="mt-3 rounded-lg border border-repressurizer-border-subtle bg-repressurizer-surface/40 px-3 py-2.5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm text-repressurizer-text">
                    {t("settings.updates.channel")}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-repressurizer-text-faint">
                    {t(`settings.updates.channel.${updateChannel}.desc`)}
                  </p>
                </div>
                <SelectMenu
                  ariaLabel={t("settings.updates.channel")}
                  value={updateChannel}
                  onChange={(value) => {
                    const channel = value === "beta" ? "beta" : "stable";
                    setAvailableUpdate(null);
                    setUpdateMessage(null);
                    settings.setSettings({ updateChannel: channel });
                  }}
                  align="right"
                  size="sm"
                  className="w-[140px] shrink-0"
                  buttonClassName="bg-repressurizer-bg"
                  options={(["stable", "beta"] as const).map((channel) => ({
                    value: channel,
                    label: t(`settings.updates.channel.${channel}`),
                  }))}
                />
              </div>
              {shouldAllowStableReturn(__APP_VERSION__, updateChannel) && (
                <p role="note" className="mt-2 text-xs leading-relaxed text-amber-300">
                  {t("settings.updates.channel.stableReturn")}
                </p>
              )}
            </div>
          )}
          {updaterCanInstall && <div className="mt-3 rounded-lg border border-repressurizer-border-subtle bg-repressurizer-surface/40 px-3 py-2.5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm text-repressurizer-text">
                  {t("settings.updates.autoCheck")}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-repressurizer-text-faint">
                  {t("settings.updates.autoCheck.desc", {
                    hours: settings.updateAutoCheckIntervalHours || 12,
                  })}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-label={t("settings.updates.autoCheck")}
                aria-checked={settings.checkUpdatesOnStartup ?? true}
                onClick={() =>
                  settings.setSettings({
                    checkUpdatesOnStartup: !(settings.checkUpdatesOnStartup ?? true),
                  })
                }
                className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  settings.checkUpdatesOnStartup ?? true
                    ? "border-repressurizer-accent bg-repressurizer-accent/20"
                    : "border-repressurizer-border bg-repressurizer-surface"
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full transition-transform ${
                    settings.checkUpdatesOnStartup ?? true
                      ? "translate-x-[22px] bg-repressurizer-accent"
                      : "translate-x-[3px] bg-repressurizer-text-muted"
                  }`}
                />
              </button>
            </div>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-repressurizer-border-subtle pt-3">
              <span className="text-xs text-repressurizer-text-muted">
                {t("settings.updates.autoCheck.interval")}
              </span>
              <SelectMenu
                ariaLabel={t("settings.updates.autoCheck.interval")}
                value={String(settings.updateAutoCheckIntervalHours || 12)}
                onChange={(value) =>
                  settings.setSettings({ updateAutoCheckIntervalHours: Number(value) })
                }
                align="right"
                size="sm"
                className="w-[140px] shrink-0"
                buttonClassName="bg-repressurizer-bg"
                options={UPDATE_CHECK_INTERVAL_OPTIONS.map((hours) => ({
                  value: String(hours),
                  label: t("settings.interval.hours", { count: hours }),
                }))}
              />
            </div>
          </div>}
          <div className="mt-4 border-t border-repressurizer-border-subtle pt-4">
            <p className="text-xs font-medium text-repressurizer-text-muted">
              {t("settings.credits.title")}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-repressurizer-text-faint">
              {t("settings.credits.body")}{" "}
              <button
                type="button"
                onClick={() => void open("https://github.com/Crimsab")}
                className="text-repressurizer-accent underline-offset-2 transition-colors hover:underline"
              >
                @Crimsab
              </button>
              .
            </p>
            <p className="mt-1 text-xs leading-relaxed text-repressurizer-text-faint">
              {t("settings.credits.thanks")}
            </p>
          </div>
        </div>
      )}

      {isSectionVisible("changelog") && <ChangelogPanel entries={changelogEntries} />}

      {isSectionVisible("reset") && (
        <div className="pt-2">
          <button
            onClick={onReset}
            className="btn-press inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-danger/30 px-4 py-2 text-sm text-repressurizer-danger transition-colors hover:bg-repressurizer-danger/10"
          >
            <ArrowCounterClockwise size={14} />
            {t("settings.reset")}
          </button>
          <p className="mt-1.5 text-xs text-repressurizer-text-faint">
            {t("settings.reset.desc")}
          </p>
        </div>
      )}
    </>
  );
}
