import { isMetadataEvent, metadataTargets, type LibraryInboxEvent } from "../lib/libraryInbox";
import { useBackgroundFetchStore } from "./backgroundFetchStore";
import { useFailedGamesStore } from "./failedGamesStore";
import { useGameStore } from "./gameStore";
import { useLibraryInboxStore } from "./libraryInboxStore";
import { useSettingsStore } from "./settingsStore";

function currentMetadata() {
  const { games, details } = useGameStore.getState();
  return {
    games, details,
    ignoredDetailFails: useFailedGamesStore.getState().fails,
    detailsMaxAgeDays: useSettingsStore.getState().detailsCacheMaxAgeDays,
  };
}

export function refreshInboxMetadata(event: LibraryInboxEvent) {
  const background = useBackgroundFetchStore.getState();
  if (background.detailsRunning) return;
  const input = currentMetadata();
  const ids = metadataTargets(event, input);
  useLibraryInboxStore.getState().reconcileMetadata(input);
  if (ids.length) background.startDetailsFetch(ids);
}

// Cache changes can outlive the dialog. Reconcile once after a batch (including
// Stop), and also after manual fetches or changes to the ignore list or TTL.
export function watchInboxMetadata() {
  const reconcile = () => {
    const inbox = useLibraryInboxStore.getState();
    if (!inbox.hydrated || useBackgroundFetchStore.getState().detailsRunning ||
        !inbox.events.some(isMetadataEvent)) return;
    const input = currentMetadata();
    if (Object.keys(input.games).length) inbox.reconcileMetadata(input);
  };
  const subscriptions = [
    useBackgroundFetchStore.subscribe((next, prev) => {
      if (prev.detailsRunning && !next.detailsRunning) reconcile();
    }),
    useGameStore.subscribe((next, prev) => {
      if (next.details !== prev.details || next.games !== prev.games) reconcile();
    }),
    useFailedGamesStore.subscribe((next, prev) => {
      if (next.fails !== prev.fails) reconcile();
    }),
    useSettingsStore.subscribe((next, prev) => {
      if (next.detailsCacheMaxAgeDays !== prev.detailsCacheMaxAgeDays) reconcile();
    }),
    useLibraryInboxStore.subscribe((next, prev) => {
      if (next.hydrated && !prev.hydrated) reconcile();
    }),
  ];
  return () => subscriptions.forEach(unsubscribe => unsubscribe());
}
