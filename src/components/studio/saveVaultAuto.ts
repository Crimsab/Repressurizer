import { invoke } from "@tauri-apps/api/core";

export type AutoState = "off" | "paused" | "waiting" | "current" | "cooldown" | "empty" |
  "unsafe" | "limit" | "full" | "changed" | "unavailable";
type Tick = { game: number; state: Exclude<AutoState, "off" | "paused"> | "saved" | "idle" };
type Listener = (account: string, tick: Tick) => void;

const listeners = new Set<Listener>();
const wakeups = new EventTarget();

export function watchSaveBackups(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function wakeSaveBackups() {
  wakeups.dispatchEvent(new Event("wake"));
}

// Rust owns permissions, scheduling per game and all file access. Keep at most
// one call in flight and stop polling entirely when no grants are active.
export function startSaveBackups(account: string, it: boolean) {
  let stopped = false;
  let running = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout>;
  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => void poll(), delay);
  }
  function wake() {
    if (running) pending = true;
    else schedule(0);
  }
  async function poll() {
    running = true;
    let delay = 0;
    try {
      const tick = await invoke<Tick | null>("save_vault", {
        account, game: 0, it, request: { action: "tick" }, session: null,
      });
      if (tick && !stopped) {
        // Drain other games one at a time, then let the native cooldown run.
        delay = tick.game ? 2_000 : 10_000;
        if (tick.game) for (const listener of listeners) listener(account, tick);
      }
    } catch {
      // The vault can be locked by an interactive picker or restore.
      delay = 15_000;
    } finally {
      running = false;
      if (!stopped && (pending || delay)) schedule(pending ? 0 : delay);
      pending = false;
    }
  }
  wakeups.addEventListener("wake", wake);
  wake();
  return () => {
    stopped = true;
    clearTimeout(timer);
    wakeups.removeEventListener("wake", wake);
  };
}
