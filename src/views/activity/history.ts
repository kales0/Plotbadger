// Reading and restoring recorded versions.

import { useEffect, useState } from 'react';
import type { Entity, HistoryEntry } from '../../../shared/types.ts';
import { api } from '../../lib/api.ts';
import { restoreHistory, useBadger } from '../../lib/store.ts';
import { errorText, fullDate } from '../../lib/util.ts';
import { confirm } from '../../ui/index.ts';

// The store's fetchHistory stops at 50 versions. Autosave can pass that in one afternoon of writing.
const LIMIT = 2000;

export interface HistoryState { entries: HistoryEntry[] | null; error: string; retry: () => void }

/** All versions of an entry (or of "project"), newest first, kept up to date while it changes. */
export function useHistory(id: string): HistoryState {
  const latest = useBadger((s) => s.activity.find((a) => a.id === id)?.entryId);
  const [loaded, setLoaded] = useState<{ id: string; entries: HistoryEntry[] } | null>(null);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    api.history(useBadger.getState().slug, id, LIMIT).then(
      (list) => { if (live) { setLoaded({ id, entries: Array.isArray(list) ? list : [] }); setError(''); } },
      (e: unknown) => { if (live) setError(errorText(e)); },
    );
    return () => { live = false; };
  }, [id, latest, round]);
  return { entries: loaded?.id === id ? loaded.entries : null, error, retry: () => setRound((n) => n + 1) };
}

/** Undo one change and everything after it. */
export async function restoreBefore(h: { id: string; entryId: string; at: string }, before: Entity | null): Promise<void> {
  const yes = await confirm(before
    ? { title: 'Restore to before this change?', message: `It goes back to how it was just before ${fullDate(h.at)}. Later changes are undone too, and stay in the history.`, confirmLabel: 'Restore' }
    : { title: 'Remove this entry?', message: 'It did not exist before this change, so it is moved to the project\'s trash folder.', confirmLabel: 'Remove', danger: true });
  if (yes) await restoreHistory(h.id, h.entryId).catch(() => undefined);
}
