// The story as a sequence: acts in order, each with its top-level beats in telling order.
// Computed once per index and branch, then shared by every spine and list on the page.

import type { Act, Beat } from '../../shared/types.ts';
import { orderedBeats } from '../../shared/access.ts';
import { inBranch } from '../../shared/graph.ts';
import type { BadgerIndex } from '../../shared/graph.ts';

export type Weight = 'core' | 'major' | 'minor' | 'gap';

export interface StoryBeat { id: string; name: string; weight: Weight }
export interface StoryAct {
  /** '' for beats that are in no act. */
  id: string;
  name: string;
  beats: StoryBeat[];
}
export interface StoryModel {
  /** Acts in order. Acts without beats are included. */
  acts: StoryAct[];
  /** Number of top-level beats. */
  count: number;
  /** Every live beat, moments included, in telling order -> its position. */
  position: Map<string, number>;
  /** Any beat -> the top-level beat it belongs to (itself when it is one). */
  topOf: Map<string, string>;
  /** Any beat -> its act id, inherited from the beat it is part of; '' when it has none. */
  actOf: Map<string, string>;
}

const WEIGHTS: Weight[] = ['core', 'major', 'minor', 'gap'];
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const orderOf = (a: Act): number => (typeof a.order === 'number' ? a.order : 1e9);

function build(index: BadgerIndex, branch: string | null): StoryModel {
  const beats = orderedBeats(index, branch);
  const live = new Map<string, Beat>(beats.map((b) => [b.id, b]));
  const position = new Map(beats.map((b, i) => [b.id, i]));
  const topOf = new Map<string, string>();
  const actOf = new Map<string, string>();
  const liveActs = (index.byType.acts as Act[]).filter((a) => a.status !== 'cut' && inBranch(a, branch, index))
    .sort((a, b) => orderOf(a) - orderOf(b) || text(a.name).localeCompare(text(b.name)));
  const knownActs = new Set(liveActs.map((a) => a.id));

  for (const b of beats) {
    const seen = new Set<string>();
    let cur: Beat = b;
    let act = '';
    for (;;) {
      seen.add(cur.id);
      if (!act && knownActs.has(text(cur.act))) act = text(cur.act);
      const parent = live.get(text(cur.parent));
      if (!parent) break;
      if (seen.has(parent.id)) { cur = b; break; } // a loop of "part of": every beat in it stands alone
      cur = parent;
    }
    topOf.set(b.id, cur.id);
    actOf.set(b.id, act);
  }

  const acts: StoryAct[] = liveActs.map((a) => ({ id: a.id, name: text(a.name) || a.id, beats: [] }));
  const loose: StoryAct = { id: '', name: 'No act', beats: [] };
  const byAct = new Map(acts.map((a) => [a.id, a]));
  let count = 0;
  for (const b of beats) {
    if (topOf.get(b.id) !== b.id) continue;
    count++;
    (byAct.get(actOf.get(b.id) ?? '') ?? loose).beats.push({
      id: b.id,
      name: text(b.name) || b.id,
      weight: WEIGHTS.find((w) => w === b.weight) ?? 'major',
    });
  }
  if (loose.beats.length) acts.push(loose);
  return { acts, count, position, topOf, actOf };
}

const cache = new WeakMap<BadgerIndex, Map<string, StoryModel>>();
const last = new Map<string, { sig: string; model: StoryModel }>();

/** The story as seen from a branch. The same object comes back until something about the sequence changes. */
export function storyModel(index: BadgerIndex, branch: string | null): StoryModel {
  let byBranch = cache.get(index);
  if (!byBranch) cache.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  let model = byBranch.get(key);
  if (!model) {
    model = build(index, branch);
    const sig = JSON.stringify([model.acts, [...model.topOf], [...model.actOf]]);
    const before = last.get(key);
    if (before?.sig === sig) model = before.model;
    else last.set(key, { sig, model });
    byBranch.set(key, model);
  }
  return model;
}
