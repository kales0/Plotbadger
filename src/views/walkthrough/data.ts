// Data helpers shared by the Playthrough and Map views: the simulation, and small list edits on entries.

import { simulatePlaythrough } from '../../../shared/playthrough.ts';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { Entity } from '../../../shared/types.ts';
import { patchEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { byPlayOrder } from '../../story/cinematics.ts';
import type { Cinematics } from '../../story/cinematics.ts';

// The index is replaced whenever entries change, so results can be kept per index and branch.
const cache = new WeakMap<BadgerIndex, Map<string, Playthrough>>();

/** The simulated playthrough of the active branch. */
export function usePlaythrough(): Playthrough {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  let byBranch = cache.get(index);
  if (!byBranch) cache.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  let play = byBranch.get(key);
  if (!play) byBranch.set(key, (play = simulatePlaythrough(index, branch)));
  return play;
}

/**
 * The cinematics the player can meet at a beat: its own, then those that play on first entering a place
 * that opens here or that the beat is set in. One that names another beat belongs to that beat only.
 */
export function cinematicsAt(step: PlayBeat, all: Cinematics): { own: Entity[]; entering: Entity[] } {
  const { beat } = step;
  const own = all.byBeat.get(beat.id) ?? [];
  const hasBeat = (c: Entity): boolean => {
    const named = liveEntity(asString(c.beat));
    return named?.type === 'beats' && named.status !== 'cut';
  };
  const entering = [...new Set([...step.newlyOpen, ...asStrings(beat.locations)])]
    .flatMap((place) => all.byPlace.get(place) ?? [])
    .filter((c) => c.trigger === 'first-enter' && !hasBeat(c));
  return { own, entering: entering.sort(byPlayOrder) };
}

export const liveEntity = (id: string): Entity | undefined => useBadger.getState().entities[id];
export const nameOf = (index: BadgerIndex, id: string): string => asString(index.byId.get(id)?.name) || id;

export function patch(id: string, fields: Record<string, unknown>): void {
  void patchEntity(id, fields).catch(() => undefined);
}

/** Save a list field; an empty list removes the key. */
export const setList = (id: string, key: string, ids: string[]): void => patch(id, { [key]: ids.length ? ids : null });

/** The current list with `add` appended and `drop` removed, or null when empty: ready to patch. */
export function listWith(id: string, key: string, add: string[], drop: string[] = []): string[] | null {
  const next = [...new Set([...asStrings(liveEntity(id)?.[key]).filter((x) => !drop.includes(x)), ...add])];
  return next.length ? next : null;
}
