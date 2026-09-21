"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

const VISIBLE_COLUMNS_KEY = "crm.people.visible-columns";

const listeners = new Set<() => void>();
let snapshot: string | null = null;
let snapshotLoaded = false;

function readStoredValue(): string | null {
  try {
    return window.localStorage.getItem(VISIBLE_COLUMNS_KEY);
  } catch {
    // Storage can be unavailable (private mode, blocked cookies); fall back to defaults.
    return null;
  }
}

function publish(value: string | null) {
  snapshot = value;
  snapshotLoaded = true;
  for (const listener of listeners) listener();
}

function handleStorageEvent(event: StorageEvent) {
  if (event.key === null || event.key === VISIBLE_COLUMNS_KEY) publish(readStoredValue());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Keep other tabs of the same workspace in sync.
  window.addEventListener("storage", handleStorageEvent);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener("storage", handleStorageEvent);
  };
}

/** Returns the raw stored string so the snapshot stays referentially stable between renders. */
function getSnapshot(): string | null {
  if (!snapshotLoaded) {
    snapshot = readStoredValue();
    snapshotLoaded = true;
  }
  return snapshot;
}

function getServerSnapshot(): string | null {
  return null;
}

/**
 * Re-projects the stored selection onto `available` so the canonical column order always wins
 * and columns that no longer exist are dropped. Falls back to showing everything.
 */
function parseColumns(raw: string | null, available: string[]): string[] {
  if (!raw) return available;
  try {
    const stored: unknown = JSON.parse(raw);
    if (!Array.isArray(stored)) return available;
    const columns = available.filter((column) => stored.includes(column));
    return columns.length ? columns : available;
  } catch {
    return available;
  }
}

/**
 * Persisted "which columns are shown" preference for the people table. Backed by localStorage,
 * read through `useSyncExternalStore` so server rendering and hydration both start from the
 * default column set before the stored preference is applied.
 *
 * @param available Canonical, referentially stable list of every selectable column.
 */
export function usePeopleColumnPreference(available: string[]): [string[], (columns: string[]) => void] {
  const raw = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const columns = useMemo(() => parseColumns(raw, available), [raw, available]);
  const setColumns = useCallback((next: string[]) => {
    const value = JSON.stringify(next);
    try {
      window.localStorage.setItem(VISIBLE_COLUMNS_KEY, value);
    } catch {
      // Persisting is best effort; the in-memory snapshot still drives the current session.
    }
    publish(value);
  }, []);
  return [columns, setColumns];
}
