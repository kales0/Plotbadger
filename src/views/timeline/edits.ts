// Changes made by dragging and clicking on the timeline. Each one can be undone from its toast.

import type { Entity } from '../../../shared/types.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { toast } from '../../ui/index.ts';
import { planDrop } from './layout.ts';
import type { Drop, Moves } from './layout.ts';
import type { Ev } from './model.ts';

const entity = (id: string): Entity | undefined => useBadger.getState().entities[id];
const nameOf = (id: string): string => asString(entity(id)?.name) || id;

function write(moves: Moves): void {
  for (const [id, patch] of moves) void patchEntity(id, patch).catch(() => undefined);
}

/** The patch that puts the touched fields back to what they are now. */
function reverse(moves: Moves): Moves {
  return new Map([...moves].map(([id, patch]) => [id, Object.fromEntries(Object.keys(patch).map((k) => [k, entity(id)?.[k] ?? null]))]));
}

function apply(moves: Moves, message: string, detail?: string): void {
  const back = reverse(moves);
  write(moves);
  toast(message, { tone: 'ok', icon: 'Check', detail, key: 'timeline', duration: 6000, action: { label: 'Undo', run: () => write(back) } });
}

export function moveEvent(ev: Ev, drop: Drop): void {
  const moves = planDrop(ev, drop);
  if (!moves.size) return;
  // The free-text date is hers to word, so it is pointed out rather than rewritten.
  const stale = 'year' in (moves.get(ev.id) ?? {}) && ev.when && ev.year !== undefined && ev.when.includes(String(ev.year));
  apply(moves, `Moved "${ev.name}"`, stale ? `Its date label still says "${ev.when}"` : undefined);
}

export function setLearnedIn(id: string, beat: string | null): void {
  if ((asString(entity(id)?.learnedIn) || null) === beat) return;
  apply(new Map([[id, { learnedIn: beat }]]), beat ? `"${nameOf(id)}" is learned in "${nameOf(beat)}"` : `"${nameOf(id)}" is never learned`);
}

export function addCause(from: string, to: string): void {
  const causes = asStrings(entity(from)?.causes);
  if (from === to || !entity(from) || causes.includes(to)) return;
  void patchEntity(from, { causes: [...causes, to] }).catch(() => undefined);
}

export function removeCause(from: string, to: string): void {
  const causes = asStrings(entity(from)?.causes).filter((x) => x !== to);
  apply(new Map([[from, { causes: causes.length ? causes : null }]]), `Removed the line to "${nameOf(to)}"`);
}

/** Double-click and the "Open in panel" buttons. */
export const openInPanel = openEntity;
