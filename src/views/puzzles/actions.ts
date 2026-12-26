// Every change the puzzle chart makes. Each reads the latest entry first, so quick successive edits add up.

import { collectionOfId } from '../../../shared/schema.ts';
import { patchEntity, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { toast } from '../../ui/index.ts';
import { addTo, removeFrom } from '../mystery/actions.ts';
import { usedBy } from '../mystery/model.ts';

const get = (id: string) => useBadger.getState().entities[id];
const typeOf = (id: string): string | undefined => get(id)?.type ?? collectionOfId(id)?.key;
const name = (id: string): string => asString(get(id)?.name) || id;

/** Puzzles that must be solved before this one, written on either side. */
export const before = (puzzle: string): string[] => [...new Set([...asStrings(get(puzzle)?.requiresPuzzles), ...usedBy(useBadger.getState().index, puzzle, 'puzzles', 'unlocks')])];

function dependsOn(puzzle: string, other: string, seen = new Set<string>()): boolean {
  if (puzzle === other) return true;
  if (seen.has(puzzle)) return false;
  seen.add(puzzle);
  return before(puzzle).some((x) => dependsOn(x, other, seen));
}

/** `first` has to be solved before `then`. Refuses to go in a circle. */
export function requirePuzzle(then: string, first: string): void {
  if (before(then).includes(first)) return;
  if (dependsOn(first, then)) {
    toast(`"${name(first)}" already comes after "${name(then)}"`, { icon: 'CircleAlert' });
    return;
  }
  addTo(then, 'requiresPuzzles', first);
}

export function removeRequirement(then: string, first: string): void {
  removeFrom(then, 'requiresPuzzles', first);
  removeFrom(first, 'unlocks', then);
}

export function requireThing(puzzle: string, id: string): void {
  if (typeOf(id) === 'puzzles') requirePuzzle(puzzle, id);
  else if (typeOf(id) === 'items') addTo(puzzle, 'requiresItems', id);
}

export function dropNeed(puzzle: string, id: string): void {
  if (typeOf(id) === 'puzzles') removeRequirement(puzzle, id);
  else removeFrom(puzzle, 'requiresItems', id);
}

export function unlockThing(puzzle: string, id: string): void {
  if (typeOf(id) === 'puzzles') requirePuzzle(id, puzzle);
  else addTo(puzzle, 'unlocks', id);
}

export function dropUnlock(puzzle: string, id: string): void {
  if (typeOf(id) === 'puzzles') removeRequirement(id, puzzle);
  else removeFrom(puzzle, 'unlocks', id);
}

/** Apply a picker's new list by adding and removing only what changed. */
export function applyPicked(was: string[], now: string[], add: (id: string) => void, drop: (id: string) => void): void {
  for (const id of was) if (!now.includes(id)) drop(id);
  for (const id of now) if (!was.includes(id)) add(id);
}

/** What a line between two cards means, or null when they cannot be joined. */
export function joinKind(from: string, to: string): 'needs' | 'after' | 'unlocks' | null {
  const a = typeOf(from);
  const b = typeOf(to);
  if (from === to) return null;
  if (a === 'puzzles') return b === 'puzzles' ? 'after' : 'unlocks';
  return a === 'items' && b === 'puzzles' ? 'needs' : null;
}

export function join(from: string, to: string): void {
  const kind = joinKind(from, to);
  if (kind === 'after') requirePuzzle(to, from);
  else if (kind === 'needs') requireThing(to, from);
  else if (kind === 'unlocks') unlockThing(from, to);
}

export const setField = (id: string, key: string, value: unknown): void => { void patchEntity(id, { [key]: value ?? null }).catch(() => undefined); };
