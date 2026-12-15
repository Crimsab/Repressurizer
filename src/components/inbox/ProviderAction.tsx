import { useEffect, useMemo, useState } from "react";
import { ArrowClockwise, GearSix, Pulse } from "@phosphor-icons/react";
import { useT, type TranslationKey } from "../../lib/i18n";
import type { LibraryInboxEvent } from "../../lib/libraryInbox";
import { METADATA_PROVIDERS } from "../../lib/metadataHealth";
import { providerRefreshAllowed, type ProviderHealthRecord } from "../../lib/providerHealth";
import { useBackgroundFetchStore } from "../../stores/backgroundFetchStore";
import { useGameStore } from "../../stores/gameStore";
import { useProviderHealthStore } from "../../stores/providerHealthStore";
import { useToastStore } from "../../stores/toastStore";
import { useSettingsStore } from "../../stores/settingsStore";

const causes = ["transient-error", "rate-limited", "private", "unavailable", "auth"];

export function providerCopy(event: LibraryInboxEvent, t: ReturnType<typeof useT>) {
  const name =
    event.provider && METADATA_PROVIDERS.includes(event.provider)
      ? t(`health.provider.${event.provider}`)
      : t("toolbar.metadataHealth");
  const key =
    event.context && causes.includes(event.context)
      ? (`inbox.provider.${event.context}` as TranslationKey)
      : "inbox.event.provider-error.detail";
  return { title: t("inbox.event.provider-error.title", { provider: name }), detail: t(key) };
}

function useRetryTime(record?: ProviderHealthRecord) {
  const retryAt = providerRefreshAllowed(record).retryAt;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!retryAt || retryAt <= now) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(3600000, Math.max(0, retryAt - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [retryAt, now]);
  return retryAt && retryAt > now ? retryAt : null;
}

type Props = {
  event: LibraryInboxEvent;
  onClose: () => void;
  onRefresh: () => void;
};

export function ProviderAction({ event, onClose, onRefresh }: Props) {
  const t = useT();
  const provider = event.provider;
  const record = useProviderHealthStore((s) => (provider ? s.providers[provider] : undefined));
  const items = useProviderHealthStore((s) => (provider === "steam-achievements" ? s.games[provider] : undefined));
  const games = useGameStore((s) => s.games);
  const ready = useSettingsStore((s) => Boolean(s.steamId64 && s.apiKey));
  const running = useBackgroundFetchStore((s) => s.achievementsRunning);
  const retryAt = useRetryTime(record);
  const targets = useMemo(() => {
    if (!items) return [];
    return Object.entries(items).flatMap(([key, result]) => {
      const appId = Number(key);
      const game = games[appId];
      if (
        !game ||
        game.is_collection_only ||
        appId <= 0 ||
        appId >= 0x80000000 ||
        !["rate-limited", "transient-error", "auth"].includes(result.lastOutcome)
      )
        return [];
      return [{ appId, name: game.name }];
    });
  }, [games, items]);

  const openTool = (tool: string) => {
    onClose();
    window.dispatchEvent(new CustomEvent("repressurizer-open-tool", { detail: tool }));
  };
  const needsSettings = event.context === "auth" || (provider === "steam-achievements" && !ready);
  const retry =
    provider === "steam-achievements" &&
    targets.length > 0 &&
    (event.context === "transient-error" || event.context === "rate-limited") &&
    !needsSettings;
  const library = provider === "steam-library" && !needsSettings;
  const disabled = (retry && running) || ((library || retry) && !!retryAt);
  const Icon = needsSettings ? GearSix : retry || library ? ArrowClockwise : Pulse;
  const label = needsSettings
    ? t("toolbar.settings")
    : retry
      ? t(running ? "inbox.provider.retrying" : "inbox.provider.retryAchievements")
      : library
        ? t("inbox.action.refresh-provider")
        : t("inbox.provider.openHealth");
  const click = () => {
    if (needsSettings) return openTool("settings");
    if (retry) {
      const fetch = useBackgroundFetchStore.getState();
      if (
        fetch.achievementsRunning ||
        !providerRefreshAllowed(useProviderHealthStore.getState().providers["steam-achievements"]).allowed
      )
        return;
      const stop = useBackgroundFetchStore.subscribe((current, previous) => {
        if (!previous.achievementsRunning || current.achievementsRunning) return;
        stop();
        const latest = useProviderHealthStore.getState().games["steam-achievements"];
        if (targets.every(({ appId }) => latest?.[appId]?.lastOutcome === "success")) {
          useToastStore.getState().success(t("inbox.provider.recovered"));
        }
      });
      fetch.startAchievementsFetch(targets);
      return;
    }
    if (library) {
      onClose();
      onRefresh();
      return;
    }
    openTool("metadata-health");
  };
  return (
    <div className="mt-2 space-y-2">
      {retry && (
        <p className="break-words text-xs text-repressurizer-text-muted">
          {t("inbox.provider.affected", {
            count: targets.length,
            games: targets
              .slice(0, 3)
              .map((g) => g.name)
              .join(", "),
          })}
        </p>
      )}
      {!!retryAt && (library || retry) && !(retry && running) && (
        <p className="text-xs text-repressurizer-text-muted" role="status">
          {t("health.backoff", { time: new Date(retryAt).toLocaleTimeString() })}
        </p>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={click}
        className="focus-ring inline-flex items-center gap-1.5 rounded-lg border border-repressurizer-border bg-repressurizer-surface px-2.5 py-1.5 text-xs font-medium text-repressurizer-text hover:border-repressurizer-accent disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Icon aria-hidden size={14} className={retry && running ? "animate-spin" : ""} />
        {label}
      </button>
    </div>
  );
}
