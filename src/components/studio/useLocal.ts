import { useCallback, useMemo, useSyncExternalStore, useRef, type Dispatch, type SetStateAction } from "react";
import { useToastStore } from "../../stores/toastStore";

const changes = new EventTarget();
export function localKey(account: string, key: string) {
  return "rp:studio:1:" + encodeURIComponent(account) + ":" + key;
}

function writeLocal(name: string, raw: string) {
  localStorage.setItem(name, raw);
  changes.dispatchEvent(new Event(name));
}

// History can swap only the exact version reviewed. Keep the original bytes for undo.
export function swapLocal(account: string, key: string, expected: string, next: string) {
  const name = localKey(account, key);
  try {
    if (localStorage.getItem(name) !== expected) return false;
    writeLocal(name, next);
    return true;
  } catch {
    return false;
  }
}

export function useLocalSnapshot(account: string, key: string) {
  const name = localKey(account, key);
  const listen = useCallback(
    (update: () => void) => {
      changes.addEventListener(name, update);
      window.addEventListener("storage", update);
      return () => {
        changes.removeEventListener(name, update);
        window.removeEventListener("storage", update);
      };
    },
    [name],
  );
  const read = useCallback(() => {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  }, [name]);
  const raw = useSyncExternalStore(listen, read, read);
  return { name, raw, read };
}

export function useLocal<T>(
  account: string,
  key: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>, (() => void) | null] {
  const { name, raw, read } = useLocalSnapshot(account, key);
  const fallback = useRef(initial);
  const decode = useCallback((src: string | null): { value: T; previous?: T } => {
    if (!src) return { value: fallback.current };
    const valid = (v: unknown) =>
      v != null &&
      typeof v === typeof fallback.current &&
      Array.isArray(v) === Array.isArray(fallback.current) &&
      (typeof v !== "object" ||
        Array.isArray(v) ||
        Object.entries(fallback.current as object).every(([k, item]) => {
          const prop = (v as Record<string, unknown>)[k];
          return prop != null && typeof prop === typeof item && Array.isArray(prop) === Array.isArray(item);
        }));
    try {
      const data = JSON.parse(src);
      if (valid(data?.value))
        return { value: data.value, previous: valid(data.previous) ? data.previous : undefined };
    } catch {
      /* Leave the original bytes intact until an explicit edit. */
    }
    return { value: fallback.current };
  }, []);
  const write = useCallback(
    (data: { value: T; previous?: T }) => {
      try {
        writeLocal(name, JSON.stringify({ ...data, changedAt: Date.now() }));
      } catch {
        useToastStore.getState().error("Storage unavailable · Salvataggio non riuscito");
      }
    },
    [name],
  );
  const change = useCallback(
    (next: SetStateAction<T>) => {
      const current = read();
      if (current !== raw && typeof next !== "function") {
        useToastStore.getState().warning("Data changed · Ricontrolla le modifiche");
        return;
      }
      const previous = decode(current).value;
      const value = typeof next === "function" ? (next as (v: T) => T)(previous) : next;
      if (!Object.is(previous, value)) write({ value, previous });
    },
    [decode, read, write, raw],
  );
  const data = useMemo(() => decode(raw), [decode, raw]);
  return [
    data.value,
    change,
    data.previous === undefined
      ? null
      : () => {
          if (raw === read()) write({ value: data.previous as T });
        },
  ];
}
