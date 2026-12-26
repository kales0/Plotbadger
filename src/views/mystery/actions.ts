// Every change the mystery views make. Each reads the latest entry first, so quick successive edits add up.

import type { Entity } from '../../../shared/types.ts';
import { patchEntity, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { toast } from '../../ui/index.ts';
import { usedBy } from './model.ts';

const get = (id: string): Entity | undefined => useBadger.getState().entities[id];
const write = (id: string, patch: Record<string, unknown>): void => { void patchEntity(id, patch).catch(() => undefined); };

export function addTo(id: string, field: string, value: string, also: Record<string, unknown> = {}): void {
  const cur = asStrings(get(id)?.[field]);
  if (!cur.includes(value)) write(id, { [field]: [...cur, value], ...also });
}

export function removeFrom(id: string, field: string, value: string): void {
  const cur = asStrings(get(id)?.[field]);
  if (!cur.includes(value)) return;
  const next = cur.filter((x) => x !== value);
  write(id, { [field]: next.length ? next : null });
}

const listedIn = (id: string, field: 'reveals' | 'clues'): string[] => [...new Set(usedBy(useBadger.getState().index, id, 'beats', field))];

/** The secret comes out in this beat and nowhere else. null = it never comes out. */
export function setReveal(secret: string, beat: string | null): void {
  for (const b of listedIn(secret, 'reveals')) if (b !== beat) removeFrom(b, 'reveals', secret);
  if (asString(get(secret)?.revealBeat) !== (beat ?? '')) write(secret, { revealBeat: beat });
}

/** Undo one "comes out in" line; the relation may be written on either side. */
export function removeReveal(secret: string, beat: string): void {
  removeFrom(beat, 'reveals', secret);
  if (asString(get(secret)?.revealBeat) === beat) write(secret, { revealBeat: null });
}

/** The clue can be found from this beat on. null = nowhere yet. */
export function setFound(clue: string, beat: string | null): void {
  for (const b of listedIn(clue, 'clues')) if (b !== beat) removeFrom(b, 'clues', clue);
  if (asString(get(clue)?.beat) !== (beat ?? '')) write(clue, { beat });
}

/** `clue` is reasoned from `fact`. Refuses to go in a circle. */
export function deduceFrom(clue: string, fact: string): void {
  const reaches = (id: string, seen: Set<string>): boolean => {
    if (id === clue) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return asStrings(get(id)?.derivedFrom).some((x) => reaches(x, seen));
  };
  if (reaches(fact, new Set())) {
    toast(`"${asString(get(fact)?.name)}" is already deduced from "${asString(get(clue)?.name)}"`, { icon: 'CircleAlert' });
    return;
  }
  addTo(clue, 'derivedFrom', fact, asString(get(clue)?.kind) ? {} : { kind: 'deduction' });
}

/** Put a secret in one case, or in none. */
export function fileSecret(secret: string, caseId: string | null): void {
  for (const c of useBadger.getState().index.byType.cases) if (c.id !== caseId && asStrings(c.secrets).includes(secret)) removeFrom(c.id, 'secrets', secret);
  if (caseId) addTo(caseId, 'secrets', secret);
}
