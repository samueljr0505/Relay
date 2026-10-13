"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

type Store = { listeners: Set<() => void>; snapshot: string | null; loaded: boolean };
const stores = new Map<string, Store>();

function getStore(storageKey: string): Store {
  let store = stores.get(storageKey);
  if (!store) {
    store = { listeners: new Set(), snapshot: null, loaded: false };
    stores.set(storageKey, store);
  }
  return store;
}

function readStoredValue(storageKey: string): string | null {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    // Storage can be unavailable (private mode, blocked cookies); fall back to defaults.
    return null;
  }
}

function publish(storageKey: string, value: string | null) {
  const store = getStore(storageKey);
  store.snapshot = value;
  store.loaded = true;
  for (const listener of store.listeners) listener();
}

const subscribers = new Map<string, (listener: () => void) => () => void>();

/** Cached per storageKey so useSyncExternalStore doesn't resubscribe on every render. */
function subscribe(storageKey: string) {
  const cached = subscribers.get(storageKey);
  if (cached) return cached;
  const subscribeFn = (listener: () => void) => {
    const store = getStore(storageKey);
    store.listeners.add(listener);
    function handleStorageEvent(event: StorageEvent) {
      // Keep other tabs of the same workspace in sync.
      if (event.key === null || event.key === storageKey) publish(storageKey, readStoredValue(storageKey));
    }
    window.addEventListener("storage", handleStorageEvent);
    return () => {
      store.listeners.delete(listener);
      window.removeEventListener("storage", handleStorageEvent);
    };
  };
  subscribers.set(storageKey, subscribeFn);
  return subscribeFn;
}

/** Returns the raw stored string so the snapshot stays referentially stable between renders. */
function getSnapshot(storageKey: string): string | null {
  const store = getStore(storageKey);
  if (!store.loaded) {
    store.snapshot = readStoredValue(storageKey);
    store.loaded = true;
  }
  return store.snapshot;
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
 * Persisted "which columns are shown" preference for a table. Backed by localStorage, read
 * through `useSyncExternalStore` so server rendering and hydration both start from the default
 * column set before the stored preference is applied.
 *
 * @param storageKey Unique key for this table's preference, e.g. "crm.people.visible-columns".
 * @param available Canonical, referentially stable list of every selectable column.
 */
export function useColumnPreference(storageKey: string, available: string[]): [string[], (columns: string[]) => void] {
  const raw = useSyncExternalStore(subscribe(storageKey), () => getSnapshot(storageKey), getServerSnapshot);
  const columns = useMemo(() => parseColumns(raw, available), [raw, available]);
  const setColumns = useCallback((next: string[]) => {
    const value = JSON.stringify(next);
    try {
      window.localStorage.setItem(storageKey, value);
    } catch {
      // Persisting is best effort; the in-memory snapshot still drives the current session.
    }
    publish(storageKey, value);
  }, [storageKey]);
  return [columns, setColumns];
}

export function usePeopleColumnPreference(available: string[]): [string[], (columns: string[]) => void] {
  // v3: bumped when "Endurance Lead" became "Lead(s)", so a stored preference naming the old
  // column doesn't hide the renamed one. v2 did the same for the stage-aware columns (Fund Stage,
  // Launch Date, Sector, Acquisition Date, Lead Source).
  return useColumnPreference("crm.people.visible-columns.v3", available);
}

export function useSearchFundColumnPreference(available: string[]): [string[], (columns: string[]) => void] {
  return useColumnPreference("crm.funds.visible-columns.v3", available);
}

export function useOperatingCompanyColumnPreference(available: string[]): [string[], (columns: string[]) => void] {
  // v2: bumped when Acquired on, Headquarters and Website were added, so a stored preference from
  // before they existed doesn't hide them.
  return useColumnPreference("crm.companies.visible-columns.v2", available);
}

function parseIdSet(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const stored: unknown = JSON.parse(raw);
    return Array.isArray(stored) ? new Set(stored.filter((item): item is string => typeof item === "string")) : new Set();
  } catch {
    return new Set();
  }
}

const BOOKMARKS_KEY = "crm.people.bookmarked";

/**
 * Which people are "starred", local to this browser only (not shared with teammates or synced to
 * the server) — the same localStorage/useSyncExternalStore pattern as the column preference above.
 */
export function usePersonBookmarks(): { isBookmarked: (personId: string) => boolean; toggleBookmark: (personId: string) => void } {
  const raw = useSyncExternalStore(subscribe(BOOKMARKS_KEY), () => getSnapshot(BOOKMARKS_KEY), getServerSnapshot);
  const ids = useMemo(() => parseIdSet(raw), [raw]);
  const toggleBookmark = useCallback((personId: string) => {
    const next = new Set(ids);
    if (next.has(personId)) next.delete(personId);
    else next.add(personId);
    const value = JSON.stringify(Array.from(next));
    try {
      window.localStorage.setItem(BOOKMARKS_KEY, value);
    } catch {
      // Persisting is best effort; the in-memory snapshot still drives the current session.
    }
    publish(BOOKMARKS_KEY, value);
  }, [ids]);
  const isBookmarked = useCallback((personId: string) => ids.has(personId), [ids]);
  return { isBookmarked, toggleBookmark };
}

const ACTING_AS_KEY = "crm.acting-as-team-member";

/**
 * Which Team Member this browser is "acting as" — not authentication (there is no login system
 * in this app), just a per-browser convenience so new records default to a real, chosen person
 * instead of "Not set"/"Unknown". Anyone can change it; it proves nothing about who is typing.
 */
export function useActingTeamMember(): [string | null, (teamMemberId: string | null) => void] {
  const teamMemberId = useSyncExternalStore(subscribe(ACTING_AS_KEY), () => getSnapshot(ACTING_AS_KEY), getServerSnapshot);
  const setActingTeamMember = useCallback((next: string | null) => {
    try {
      if (next) window.localStorage.setItem(ACTING_AS_KEY, next);
      else window.localStorage.removeItem(ACTING_AS_KEY);
    } catch {
      // Persisting is best effort; the in-memory snapshot still drives the current session.
    }
    publish(ACTING_AS_KEY, next);
  }, []);
  return [teamMemberId, setActingTeamMember];
}
