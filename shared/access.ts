// Plotbadger — which locations the player can reach at each point of the story.
// Beats carry deltas (`opens` / `closes`); locations may be `openFromStart`. Walking the beats in
// telling order gives the set of reachable places at every beat. Pure; used by checks and views.
// Erasable TypeScript only.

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

export interface LocationAccess {
  /** False when nothing in the project uses opens / closes / openFromStart yet: treat every place as reachable. */
  tracked: boolean;
  beats: Beat[];
  /** beat id -> location ids reachable while that beat is current (after applying its own opens/closes). */
  openAt: Map<string, Set<string>>;
  /** location id -> id of the first beat at which it is reachable ('' = from the start). */
  firstOpen: Map<string, string>;
}

export function locationAccess(index: BadgerIndex, activeBranch: string | null = null): LocationAccess {
  const beats = orderedBeats(index, activeBranch);
  const locations = index.byType.locations.filter((l: Entity) => l.status !== 'cut');

  const open = new Set<string>();
  const firstOpen = new Map<string, string>();
  for (const l of locations) if (l.openFromStart === true) for (const id of withDescendants(l.id, index)) { open.add(id); firstOpen.set(id, ''); }

  // A dialogue exchange can give a location, and a puzzle can unlock one. Those open at the beat the
  // dialogue / puzzle belongs to; with no beat set they are treated as open from the start.
  const alsoOpens = new Map<string, string[]>();
  const grant = (beatId: unknown, locs: string[]): void => {
    const places = locs.filter((id) => index.byId.get(id)?.type === 'locations');
    if (!places.length) return;
    const key = typeof beatId === 'string' && index.byId.has(beatId) ? beatId : '';
    alsoOpens.set(key, [...(alsoOpens.get(key) ?? []), ...places]);
  };
  for (const d of index.byType.dialogues ?? []) {
    if (d.status === 'cut' || !inBranch(d, activeBranch, index) || !Array.isArray(d.nodes)) continue;
    for (const n of d.nodes) if (n && typeof n === 'object') grant(d.beat, ids((n as Record<string, unknown>).gives));
  }
  for (const p of index.byType.puzzles ?? []) {
    if (p.status !== 'cut' && inBranch(p, activeBranch, index)) grant(p.beat, ids(p.unlocks));
  }
  for (const id of alsoOpens.get('') ?? []) for (const x of withDescendants(id, index)) { open.add(x); if (!firstOpen.has(x)) firstOpen.set(x, ''); }

  const tracked = alsoOpens.size > 0 || locations.some((l) => l.openFromStart === true)
    || beats.some((b) => ids(b.opens).length > 0 || ids(b.closes).length > 0);

  const openAt = new Map<string, Set<string>>();
  for (const b of beats) {
    for (const id of [...ids(b.opens), ...(alsoOpens.get(b.id) ?? [])]) for (const x of withDescendants(id, index)) { open.add(x); if (!firstOpen.has(x)) firstOpen.set(x, b.id); }
    for (const id of ids(b.closes)) for (const x of withDescendants(id, index)) open.delete(x);
    openAt.set(b.id, new Set(open));
  }
  return { tracked, beats, openAt, firstOpen };
}
