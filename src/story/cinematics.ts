// Where cinematics fall in the story: which beat each one plays in and which place it belongs to.
// Computed once per index and branch, then shared by every row, card and list on the page.

import type { Entity } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldOption } from '../../shared/schema.ts';
import { inBranch } from '../../shared/graph.ts';
import type { BadgerIndex } from '../../shared/graph.ts';
import type { Preset } from '../entity/create.tsx';
import { useBadger } from '../lib/store.ts';
import { asString, asStrings } from '../lib/util.ts';

export const CINEMATIC = COLLECTION_BY_KEY.cinematics;
export const TRIGGERS: FieldOption[] = CINEMATIC.fields.find((f) => f.key === 'trigger')?.options ?? [];

export interface Cinematics {
  /** Beat id -> the live cinematics that play in it, in the order they play. */
  byBeat: Map<string, Entity[]>;
  /** Place id -> the live cinematics set there. */
  byPlace: Map<string, Entity[]>;
}

const NONE: Entity[] = [];
/** From the start of a beat to its end; whatever has no moment of its own comes last. */
const PLAY_ORDER = ['beat-start', 'first-enter', 'every-enter', 'during', 'beat-end', 'other'];
const rank = (e: Entity): number => { const i = PLAY_ORDER.indexOf(asString(e.trigger)); return i < 0 ? PLAY_ORDER.length : i; };
export const byPlayOrder = (a: Entity, b: Entity): number => rank(a) - rank(b) || cinematicName(a).localeCompare(cinematicName(b));

export const cinematicName = (e: Entity): string => asString(e.name) || e.id;

function build(index: BadgerIndex, branch: string | null): Cinematics {
  const byBeat = new Map<string, Entity[]>();
  const byPlace = new Map<string, Entity[]>();
  const put = (map: Map<string, Entity[]>, id: string, type: string, e: Entity) => {
    if (index.byId.get(id)?.type !== type) return;
    const list = map.get(id);
    if (list) list.push(e); else map.set(id, [e]);
  };
  for (const e of (index.byType.cinematics ?? []).filter((c) => c.status !== 'cut' && inBranch(c, branch, index)).sort(byPlayOrder)) {
    put(byBeat, asString(e.beat), 'beats', e);
    put(byPlace, asString(e.location), 'locations', e);
  }
  return { byBeat, byPlace };
}

/** Keeps the lists (and the map) that hold the same entries as before, so only what changed is drawn again. */
function settle(next: Map<string, Entity[]>, before: Map<string, Entity[]> | undefined): Map<string, Entity[]> {
  if (!before) return next;
  let same = next.size === before.size;
  for (const [id, list] of next) {
    const old = before.get(id);
    if (old && old.length === list.length && old.every((e, i) => e === list[i])) next.set(id, old);
    else same = false;
  }
  return same ? before : next;
}

const cache = new WeakMap<BadgerIndex, Map<string, Cinematics>>();
const last = new Map<string, Cinematics>();

/** Cinematics as seen from a branch (null = every branch). Cut ones are left out. */
export function cinematicsIn(index: BadgerIndex, branch: string | null): Cinematics {
  let byBranch = cache.get(index);
  if (!byBranch) cache.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  let all = byBranch.get(key);
  if (!all) {
    const before = last.get(key);
    const fresh = build(index, branch);
    all = { byBeat: settle(fresh.byBeat, before?.byBeat), byPlace: settle(fresh.byPlace, before?.byPlace) };
    if (before && all.byBeat === before.byBeat && all.byPlace === before.byPlace) all = before;
    last.set(key, all);
    byBranch.set(key, all);
  }
  return all;
}

/** Cinematics of the active branch, by beat and by place. */
export const useCinematics = (): Cinematics => useBadger((s) => cinematicsIn(s.index, s.activeBranch));

/** The cinematics of one beat, in the order they play. The same array until one of them changes. */
export const useBeatCinematics = (beatId: string): Entity[] => useBadger((s) => cinematicsIn(s.index, s.activeBranch).byBeat.get(beatId) ?? NONE);

/**
 * What a new cinematic starts out with. It belongs to the same versions of the story as the beat or place
 * it is added to; while a branch is active the "New cinematic" dialog puts it in that branch.
 */
export function cinematicPreset(at: { beat?: string; location?: string; trigger: string }): Preset {
  const { activeBranch, entities } = useBadger.getState();
  const branches = activeBranch ? [] : asStrings(entities[at.beat ?? at.location ?? '']?.branches);
  return { ...at, ...(branches.length ? { branches } : {}) };
}
