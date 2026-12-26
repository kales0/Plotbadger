// One-click ways to clear a blocker: set the beat at the place, obtain the item, start the conversation… in this beat.

import type { BadgerIndex } from '../../../shared/graph.ts';
import type { Beat } from '../../../shared/types.ts';
import type { PlayBeat } from '../../../shared/playthrough.ts';
import { isVisible } from '../../lib/store.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
import { listWith, liveEntity, nameOf, patch } from './data.ts';

export interface Fix { label: string; icon: string; run: () => void }

/**
 * Set a beat at one more place. A moment that uses the places of the beat it is part of keeps those:
 * they become its own, together with the new one.
 */
export function addPlace(step: PlayBeat, place: string): void {
  const own = asStrings(liveEntity(step.beat.id)?.locations);
  patch(step.beat.id, { locations: [...new Set([...own, ...(step.placesFrom ? step.places : []), place])] });
}

/** Take a place off a beat. */
export function dropPlace(beatId: string, place: string): void {
  patch(beatId, { locations: listWith(beatId, 'locations', [], [place]) });
}

export function fixesFor(id: string, step: PlayBeat, index: BadgerIndex, tracked: boolean, depth = 0): Fix[] {
  const e = index.byId.get(id);
  if (!e || e.status === 'cut' || !isVisible(e) || depth > 3) return [];
  const beat: Beat = step.beat;
  const name = nameOf(index, id);
  /**
   * The entry names a beat that is neither this one nor a beat this one is a moment of. It then belongs to that
   * beat's version of its place, and nothing done to the places of this beat brings it within reach here.
   */
  const elsewhere = (own: unknown): boolean => {
    const other = asString(own);
    if (index.byId.get(other)?.type !== 'beats') return false;
    const seen = new Set<string>();
    for (let cur = beat.id; cur && !seen.has(cur); cur = asString(index.byId.get(cur)?.parent)) {
      if (cur === other) return false;
      seen.add(cur);
    }
    return true;
  };
  const shut = (place: unknown): Fix[] => {
    const p = index.byId.get(asString(place));
    if (!tracked || !p || p.type !== 'locations' || p.status === 'cut' || !isVisible(p) || step.openLocations.includes(p.id)) return [];
    // A locked place is one of the beat's places already: what helps is whatever unlocks it.
    const lock = step.lockedPlaces.find((l) => l.id === p.id);
    if (lock) return lock.by ? fixesFor(lock.by, step, index, tracked, depth + 1) : [];
    return [{ label: `Set this beat at ${nameOf(index, p.id)}${step.places.length ? ' too' : ''}`, icon: 'MapPin', run: () => addPlace(step, p.id) }];
  };
  const missing = (ids: string[]): Fix[] => {
    const known = new Set([...step.puzzlesWaiting, ...step.dialogues.flatMap((d) => d.exchanges)].flatMap((x) => x.needs.map((n) => n.id)));
    const next = ids.find((x) => known.has(x)) ?? ids[0];
    return next && next !== id ? fixesFor(next, step, index, tracked, depth + 1) : [];
  };
  const isPlace = (v: unknown): boolean => index.byId.get(asString(v))?.type === 'locations';
  switch (e.type) {
    case 'items': {
      const obtain: Fix = { label: `Obtain ${name} in this beat`, icon: 'Package', run: () => patch(id, { obtainedIn: beat.id }) };
      return isPlace(e.location) && !elsewhere(e.obtainedIn) ? shut(e.location) : [obtain];
    }
    case 'clues': {
      const available: Fix = { label: `Make ${name} available from this beat`, icon: 'Search', run: () => patch(id, { beat: beat.id }) };
      if (isPlace(e.foundAt)) return elsewhere(e.beat) ? [available] : shut(e.foundAt);
      return [available, ...(asString(e.via) ? missing([asString(e.via)]) : [])];
    }
    case 'secrets':
      return [{ label: `Reveal ${name} in this beat`, icon: 'KeyRound', run: () => patch(beat.id, { reveals: listWith(beat.id, 'reveals', [id]) }) }];
    case 'puzzles': {
      const waiting = step.puzzlesWaiting.find((p) => p.id === id);
      const move: Fix = { label: `Move ${name} to this beat`, icon: 'Puzzle', run: () => patch(id, { beat: beat.id }) };
      if (elsewhere(e.beat)) return [move];
      const place = shut(e.location);
      if (place.length) return place;
      if (waiting?.needs.length) return missing(waiting.needs.map((n) => n.id));
      return waiting ? [] : [move];
    }
    case 'dialogues': {
      if (!asRows(e.nodes).length) return [];
      const now = step.dialogues.find((d) => d.id === id);
      if (now) return missing(now.exchanges.flatMap((x) => x.needs.map((n) => n.id)));
      const start: Fix = { label: `Start ${name} in this beat`, icon: 'MessagesSquare', run: () => patch(id, { beat: beat.id, ...(asString(e.until) ? { until: null } : {}) }) };
      if (elsewhere(e.beat)) return [start];
      const place = shut(e.location);
      return place.length ? place : [start];
    }
    default: return [];
  }
}
