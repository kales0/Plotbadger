// Entries that are in an act without being one of its beats, and entries that are nowhere in the story yet.
// Pure; the lists are worked out once per index.

import type { CollectionKey, Entity } from '../../shared/types.ts';
import type { BadgerIndex } from '../../shared/graph.ts';
import { asString, asStrings } from '../lib/util.ts';
import { beatsInvolving } from './appearances.ts';

/**
 * The pieces of story that want a place in it: things that happen or play out. The Unassigned section lists
 * these, in this order, when they are in no act and on no beat. Cast, places, items, clues and lore are not
 * listed there: they are what the story is told with, and most of them never sit on one beat.
 */
export const STORY_KINDS: CollectionKey[] = ['cases', 'puzzles', 'dialogues', 'cinematics', 'scripts', 'ideas'];

/** Acts themselves, beats (which have their one `act`) and branches are never loose in an act. */
export const canBeLoose = (e: Entity): boolean => e.type !== 'acts' && e.type !== 'beats' && e.type !== 'branches';

/** The acts an entry is placed in directly. Ids of acts that do not exist are left out. */
export function actsOf(e: Entity, index: BadgerIndex): string[] {
  return canBeLoose(e) ? [...new Set(asStrings(e.acts))].filter((id) => index.byId.get(id)?.type === 'acts') : [];
}

const byName = (a: Entity, b: Entity): number => asString(a.name).localeCompare(asString(b.name), undefined, { numeric: true }) || a.id.localeCompare(b.id);

/** Act id -> the entries placed in it: first those in the act's own order, then the others by name. */
export function placedByAct(index: BadgerIndex): Map<string, Entity[]> {
  const map = new Map<string, Entity[]>();
  for (const e of index.byId.values()) {
    for (const act of actsOf(e, index)) {
      const list = map.get(act);
      if (list) list.push(e);
      else map.set(act, [e]);
    }
  }
  for (const [act, list] of map) {
    const at = new Map(asStrings(index.byId.get(act)?.looseOrder).map((id, i) => [id, i]));
    list.sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9) || byName(a, b));
  }
  return map;
}

export interface Loose {
  byAct: ReadonlyMap<string, Entity[]>;
  /** Story material in no act and in no beat, by kind and then by name. */
  nowhere: Entity[];
}

const cache = new WeakMap<BadgerIndex, Loose>();

/** Cut entries and those of other branches are included; the views leave out what they do not show. */
export function looseEntries(index: BadgerIndex): Loose {
  let loose = cache.get(index);
  if (!loose) {
    const nowhere = STORY_KINDS.flatMap((kind) => (index.byType[kind] ?? [])
      .filter((e) => actsOf(e, index).length === 0 && beatsInvolving(e.id, index).length === 0)
      .sort(byName));
    cache.set(index, (loose = { byAct: placedByAct(index), nowhere }));
  }
  return loose;
}
