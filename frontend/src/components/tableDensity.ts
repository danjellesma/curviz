/**
 * How tightly every data table packs its rows: "comfortable" (the default) or "compact".
 *
 * One choice for the whole page, remembered in localStorage like the theme. It is applied as
 * `<html data-table-density>`, so `dataTable.css` restyles every `.data-table` at once,
 * the Explorer pivot included, without re-rendering them.
 */
import { useSyncExternalStore } from "react";

export type TableDensity = "comfortable" | "compact";

export const DENSITY_STORAGE_KEY = "curviz-table-density";

/** Parse a stored value; anything unknown (or absent) means "comfortable". Pure. */
export function parseDensity(value: string | null): TableDensity {
  return value === "compact" ? "compact" : "comfortable";
}

/** Read the persisted choice; localStorage can throw in privacy modes. */
function storedDensity(): TableDensity {
  if (typeof window === "undefined") return "comfortable";
  try {
    return parseDensity(window.localStorage.getItem(DENSITY_STORAGE_KEY));
  } catch {
    return "comfortable";
  }
}

const listeners = new Set<() => void>();

// Kept in memory, so the choice still works for this visit when storage is unavailable.
let current = storedDensity();

function applyDensity(): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.tableDensity = current;
}

// Applied when the first table module loads, before anything renders.
applyDensity();

export function getDensity(): TableDensity {
  return current;
}

/** Persist the choice, apply it immediately and tell subscribers. */
export function setDensity(next: TableDensity): void {
  current = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, next);
    } catch {
      // Storage may be unavailable; the attribute still applies.
    }
  }
  applyDensity();
  for (const listener of Array.from(listeners)) listener();
}

export function subscribeDensity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useDensity(): TableDensity {
  return useSyncExternalStore(subscribeDensity, getDensity, getDensity);
}
