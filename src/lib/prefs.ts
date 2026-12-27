// UI preferences in localStorage. Per project by default (filters, layouts, collapsed sections);
// useGlobalPref for things that should be the same everywhere. Story data never goes here.

import { useCallback, useSyncExternalStore } from 'react';
import { getRoute, useRoute } from './router.ts';

const cache = new Map<string, { raw: string | null; value: unknown }>();
const listeners = new Map<string, Set<() => void>>();

function read<T>(key: string, fallback: T): T {
  let raw: string | null = null;
  try { raw = localStorage.getItem(key); } catch { /* storage disabled */ }
  if (raw === null) return fallback;
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.value as T;
  try {
    const value = JSON.parse(raw) as T;
    cache.set(key, { raw, value });
    return value;
  } catch { return fallback; }
}

function write(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage full or disabled: the preference simply does not persist */ }
  listeners.get(key)?.forEach((l) => l());
}

// A preference changed in another tab of this browser: tell whoever reads it here, so two tabs never disagree.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage) return;
    if (e.key === null) listeners.forEach((set) => set.forEach((l) => l()));
    else listeners.get(e.key)?.forEach((l) => l());
  });
}

const projectKey = (slug: string, key: string) => `badger.pref.${slug}.${key}`;

export function getPref<T>(key: string, fallback: T, slug = getRoute().slug): T {
  return read(projectKey(slug, key), fallback);
}

export function setPref(key: string, value: unknown, slug = getRoute().slug): void {
  write(projectKey(slug, key), value);
}

function useStored<T>(fullKey: string, fallback: T): [T, (value: T) => void] {
  const subscribe = useCallback((l: () => void) => {
    let set = listeners.get(fullKey);
    if (!set) listeners.set(fullKey, (set = new Set()));
    set.add(l);
    return () => { set.delete(l); };
  }, [fullKey]);
  // The raw string is the snapshot; it is stable even when `fallback` is a fresh object each render.
  const raw = useSyncExternalStore(subscribe, () => { try { return localStorage.getItem(fullKey); } catch { return null; } });
  const value = raw === null ? fallback : read(fullKey, fallback);
  const set = useCallback((v: T) => write(fullKey, v), [fullKey]);
  return [value, set];
}

/** Per-project persisted state: const [layout, setLayout] = usePref('col.beats.layout', 'cards'). */
export function usePref<T>(key: string, fallback: T): [T, (value: T) => void] {
  return useStored(projectKey(useRoute().slug, key), fallback);
}

/** Persisted state shared by every project. */
export function useGlobalPref<T>(key: string, fallback: T): [T, (value: T) => void] {
  return useStored(`badger.${key}`, fallback);
}
