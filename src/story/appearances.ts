// Where in the story an entry appears. Pure; results are cached per index.

import type { CollectionKey, Entity } from '../../shared/types.ts';
import { orderedBeats, withDescendants } from '../../shared/access.ts';
import { inBranch } from '../../shared/graph.ts';
import type { BadgerIndex, RefEdge } from '../../shared/graph.ts';

/**
 * Entries that bring another entry into a beat: "a dialogue in that beat happens at this place".
 * Target collection -> "<collection>.<field>" of the entries pointing at it that count as an appearance.
 */
const CARRIED_BY: Partial<Record<CollectionKey, string[]>> = {
  characters: ['dialogues.character', 'scripts.lines.speaker', 'clues.source'],
  factions: ['characters.faction'],
  locations: ['dialogues.location', 'scripts.location', 'puzzles.location', 'clues.foundAt', 'items.location'],
  items: ['puzzles.requiresItems', 'puzzles.unlocks', 'dialogues.nodes.requires', 'dialogues.nodes.gives', 'clues.via'],
  puzzles: ['dialogues.nodes.requires'],
  clues: ['puzzles.unlocks', 'dialogues.nodes.requires', 'dialogues.nodes.gives'],
  secrets: ['puzzles.unlocks', 'clues.pointsTo', 'dialogues.nodes.requires', 'dialogues.nodes.gives'],
};

/** The same idea in the other direction: fields of the entry itself that name something found in a beat. */
const CARRIES: Partial<Record<CollectionKey, string[]>> = {
  items: ['usedIn'],
  lore: ['evidence'],
  themes: ['expressedIn'],
};

/** Mentions count when they are part of what happens, not when they are talk about the entry. */
const isTalk = (e: RefEdge): boolean => e.via === 'mention' && (e.field === 'notes' || e.field === 'rationale');

const live = (e: Entity | undefined): e is Entity => !!e && e.status !== 'cut';

/** Beats tied to an entry without going through anything else. */
function direct(id: string, index: BadgerIndex, into: Set<string>, onlyField?: string): void {
  if (!onlyField) for (const e of index.in.get(id) ?? []) {
    const from = index.byId.get(e.from);
    if (from?.type === 'beats' && live(from) && !isTalk(e)) into.add(from.id);
  }
  for (const e of index.out.get(id) ?? []) {
    if (e.via === 'mention' || (onlyField && e.field !== onlyField)) continue;
    const to = index.byId.get(e.to);
    if (to?.type === 'beats' && live(to)) into.add(to.id);
  }
}

function collect(entity: Entity, index: BadgerIndex): Set<string> {
  const found = new Set<string>();
  // Being in a room is being in the building.
  const ids = entity.type === 'locations' ? withDescendants(entity.id, index) : [entity.id];
  const carriers = CARRIED_BY[entity.type] ?? [];
  const carried = CARRIES[entity.type] ?? [];
  for (const id of ids) {
    direct(id, index, found);
    if (carriers.length) for (const e of index.in.get(id) ?? []) {
      const from = index.byId.get(e.from);
      if (e.via !== 'field' || !live(from) || !carriers.includes(`${from.type}.${e.field}`)) continue;
      // A place is visited when an item is picked up there, not when that item is used later.
      direct(from.id, index, found, entity.type === 'locations' && from.type === 'items' ? 'obtainedIn' : undefined);
    }
    if (carried.length) for (const e of index.out.get(id) ?? []) {
      const to = index.byId.get(e.to);
      if (e.via === 'field' && carried.includes(e.field ?? '') && live(to) && to.type !== 'beats') direct(to.id, index, found);
    }
  }
  return found;
}

interface Cached { order: Map<string, number>; byId: Map<string, string[]> }
const cache = new WeakMap<BadgerIndex, Cached>();

/** Ids of the beats where an entry appears, in story order: directly, or through one other entry. A beat appears in itself. */
export function beatsInvolving(id: string, index: BadgerIndex): string[] {
  let hit = cache.get(index);
  if (!hit) cache.set(index, (hit = { order: new Map(orderedBeats(index).map((b, i) => [b.id, i])), byId: new Map() }));
  let list = hit.byId.get(id);
  if (!list) {
    const entity = index.byId.get(id);
    const { order } = hit;
    list = !entity ? [] : entity.type === 'beats' ? [id]
      : [...collect(entity, index)].sort((a, b) => (order.get(a) ?? 1e9) - (order.get(b) ?? 1e9));
    hit.byId.set(id, list);
  }
  return list;
}

/** The same, limited to beats that exist in a branch (null = every branch). */
export function visibleBeats(id: string, index: BadgerIndex, branch: string | null): string[] {
  const all = beatsInvolving(id, index);
  return branch ? all.filter((b) => { const e = index.byId.get(b); return !!e && inBranch(e, branch, index); }) : all;
}
