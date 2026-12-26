// The Changes switch: while it is on, every page shows what agents changed since the author last accepted.
// Which entries that is and what is different in them is worked out in views/review/changed.ts.

import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import type { CollectionKey } from '../../shared/types.ts';
import { acceptable, fieldChanges, readMarks } from '../views/review/changed.ts';
import type { FieldChange, Marks } from '../views/review/changed.ts';
import { setPref, usePref } from './prefs.ts';
import { navigate } from './router.ts';
import { patchEntity, useBadger } from './store.ts';
import { toast } from './toast.ts';

const KEY = 'changes.on';

/** Is the switch on? Remembered per project. */
export function useReviewing(): boolean {
  return usePref<boolean>(KEY, false)[0] === true;
}

export function setReviewing(on: boolean): void {
  setPref(KEY, on || undefined);
}

export function useMarks(): Marks {
  return useBadger((s) => readMarks(s.review));
}

const NONE: ReadonlyMap<string, FieldChange> = new Map();

/** The fields of an entry that differ from what was last accepted. Empty while the switch is off, and for a new entry. */
export function useFieldChanges(id: string): ReadonlyMap<string, FieldChange> {
  const on = useReviewing();
  return useBadger((s) => (on ? fieldChanges(s.review[id], s.entities[id]) : NONE));
}

/** Puts one field back to what it was. When nothing else differs, the server drops the mark by itself. */
export async function revertField(id: string, { key, label, before }: FieldChange): Promise<void> {
  const now = useBadger.getState().entities[id]?.[key];
  await patchEntity(id, { [key]: before[key] ?? null });
  toast(`${label} put back`, { tone: 'ok', key: 'review', action: { label: 'Undo', run: () => { void patchEntity(id, { [key]: now ?? null }).catch(() => undefined); } } });
}

/** The Review page with nothing on it but what was deleted from these collections. */
export function reviewDeleted(types: CollectionKey[]): void {
  setPref('review.filter', { who: [], type: types, kind: ['deleted'] });
  navigate('review');
}

// ───────────── what the page lists ─────────────

/** False inside the side panel: what it shows is not on the page. */
export const OnPage = createContext(true);

const listed = new Map<string, number>();
const listeners = new Set<() => void>();
let snapshot: string[] = [];
let waiting = false;

/** A whole list comes and goes in one go, so it is told once. */
function tell(): void {
  if (waiting) return;
  waiting = true;
  queueMicrotask(() => {
    waiting = false;
    snapshot = [...listed.keys()];
    for (const l of listeners) l();
  });
}

/** Counts an entry as listed on the page for as long as the mark that calls this is there. */
export function useListed(id: string, on: boolean): void {
  const here = useContext(OnPage);
  useEffect(() => {
    if (!on || !here) return;
    listed.set(id, (listed.get(id) ?? 0) + 1);
    tell();
    return () => {
      const n = (listed.get(id) ?? 1) - 1;
      if (n) listed.set(id, n);
      else listed.delete(id);
      tell();
    };
  }, [id, on, here]);
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The new and changed entries the page lists right now, filters, tabs and folded groups taken into account. */
export function useListedChanges(): string[] {
  const ids = useSyncExternalStore(subscribe, () => snapshot);
  return acceptable(ids, useMarks());
}
