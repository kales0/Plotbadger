// Plotbadger — which locations the player can go to in each beat.
// A beat's own places, with everything inside them, are the only places the player can go to during that beat.
// Locks on those places (a puzzle that unlocks one, an exchange that gives one) are worked out in playthrough.ts.
// Pure; used by the simulation, the checks and the views. Erasable TypeScript only.

import type { Beat, Entity } from './types.ts';
import type { BadgerIndex } from './graph.ts';
import { inBranch } from './graph.ts';

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

/** [act order, …ancestor orders, own order]; missing orders sort last. */
function position(beat: Beat, index: BadgerIndex): number[] {
  const orders: number[] = [];
  const seen = new Set<string>();
  let cur: Beat | undefined = beat;
  let act: string | undefined;
  while (cur && cur.type === 'beats' && !seen.has(cur.id)) {
    seen.add(cur.id);
    orders.unshift(num(cur.order) ?? 1e9);
    if (typeof cur.act === 'string' && cur.act) act = act ?? cur.act;
    cur = typeof cur.parent === 'string' ? (index.byId.get(cur.parent) as Beat | undefined) : undefined;
  }
  const actOrder = act ? num(index.byId.get(act)?.order) ?? 1e9 : 1e9;
  return [actOrder, ...orders];
}

/** Live beats of the active branch in telling order: by act, then order, with moments after the beat they belong to. */
export function orderedBeats(index: BadgerIndex, activeBranch: string | null = null): Beat[] {
  const beats = (index.byType.beats as Beat[]).filter((b) => b.status !== 'cut' && inBranch(b, activeBranch, index));
  const keyed = beats.map((b) => ({ b, p: position(b, index) }));
  keyed.sort((x, y) => {
    for (let i = 0; i < Math.max(x.p.length, y.p.length); i++) {
      const a = x.p[i] ?? -1, c = y.p[i] ?? -1;   // a parent sorts before its own moments
      if (a !== c) return a - c;
    }
    return x.b.name.localeCompare(y.b.name);
  });
  return keyed.map((k) => k.b);
}

/** A location and everything inside it. */
export function withDescendants(locId: string, index: BadgerIndex): string[] {
  const out = [locId];
  for (let i = 0; i < out.length; i++) {
    for (const l of index.byType.locations) if (l.parent === out[i] && !out.includes(l.id)) out.push(l.id);
  }
  return out;
}

/**
 * The places a beat is set at. A moment with none of its own uses those of the nearest beat above it that has some;
 * `from` is then that beat. A reference to something that is not a location counts as not set.
 */
export function beatPlaces(beat: Beat, index: BadgerIndex): { places: string[]; from?: string } {
  const seen = new Set<string>();
  let cur: Entity | undefined = beat;
  while (cur && cur.type === 'beats' && !seen.has(cur.id)) {
    seen.add(cur.id);
    const places = [...new Set(ids(cur.locations))].filter((id) => index.byId.get(id)?.type === 'locations');
    if (places.length) return cur === beat ? { places } : { places, from: cur.id };
    cur = typeof cur.parent === 'string' ? index.byId.get(cur.parent) : undefined;
  }
  return { places: [] };
}

export interface LocationAccess {
  /** False while no beat has a place: every place then counts as reachable in every beat. */
  tracked: boolean;
  beats: Beat[];
  /** beat id -> the locations the player can go to in that beat: its places and everything inside them. */
  openAt: Map<string, Set<string>>;
  /** location id -> id of the first beat it is part of. A location that is in no beat has no entry. */
  firstOpen: Map<string, string>;
}

export function locationAccess(index: BadgerIndex, activeBranch: string | null = null): LocationAccess {
  const beats = orderedBeats(index, activeBranch);
  const live = new Set(index.byType.locations.filter((l: Entity) => l.status !== 'cut' && inBranch(l, activeBranch, index)).map((l) => l.id));
  const set = beats.map((b) => beatPlaces(b, index).places.filter((id) => live.has(id)));
  const tracked = set.some((places) => places.length > 0);

  const openAt = new Map<string, Set<string>>();
  const firstOpen = new Map<string, string>();
  beats.forEach((b, i) => {
    const open = tracked ? new Set(set[i].flatMap((id) => withDescendants(id, index)).filter((id) => live.has(id))) : new Set(live);
    for (const id of open) if (!firstOpen.has(id)) firstOpen.set(id, b.id);
    openAt.set(b.id, open);
  });
  return { tracked, beats, openAt, firstOpen };
}
