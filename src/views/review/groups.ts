// The review queue in groups: by session, story part, agent, collection or time. Pure functions.

import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { entityEdges } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { COLLECTIONS, COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { actorLabel, asString, listed } from '../../lib/util.ts';
import { beatsInvolving } from '../../story/appearances.ts';
import { storyModel } from '../../story/storyModel.ts';
import { clock, dayLabel } from '../activity/log.ts';
import { sortedActs, tellingRank } from '../outline/model.ts';
import type { ChangeKind, QueueItem } from './queue.ts';

export type GroupBy = 'session' | 'story' | 'agent' | 'collection' | 'time';

export interface QueueGroup { key: string; label: string; items: QueueItem[]; by?: string; type?: CollectionKey }

// ───────────── sessions ─────────────

/** Changes without a task belong together while no two neighbours are further apart than this. */
const GAP_MS = 30 * 60_000;

/** "Today 14:05 to 14:40"; one time when both ends fall in the same minute. */
export function timeRange(from: string, to: string, now: number): string {
  const [first, last] = [from, to].map((at) => `${dayLabel(at, now)} ${clock(at)}`.trim());
  if (first === last) return first;
  return `${first} to ${dayLabel(from, now) === dayLabel(to, now) ? clock(to) : last}`;
}

/**
 * One author's changes for one task, or one author's run of changes without a task. The newest session comes first.
 * Inside a session the changes are in story order when `index` is given, and newest first without it.
 */
function groupSessions(items: QueueItem[], now: number, index?: BadgerIndex): QueueGroup[] {
  const time = (x: QueueItem): number => { const t = Date.parse(x.at); return Number.isFinite(t) ? t : -Infinity; };
  // Equal times (two unreadable ones included) keep the order they came in.
  const sorted = [...items].sort((a, b) => (time(a) === time(b) ? 0 : time(b) - time(a)));
  const groups: QueueGroup[] = [];
  const open = new Map<string, QueueGroup>();
  for (const x of sorted) {
    const id = JSON.stringify([x.by, x.task ?? null]);
    const known = open.get(id);
    if (known && (x.task || !(time(known.items[known.items.length - 1]) - time(x) > GAP_MS))) { known.items.push(x); continue; }
    const g: QueueGroup = { key: id, label: x.task ?? '', by: x.by, items: [x] };
    open.set(id, g);
    groups.push(g);
  }
  for (const g of groups) {
    if (g.label) continue;
    const oldest = g.items[g.items.length - 1].at;
    g.key += oldest; // stays the same while new changes arrive on top
    g.label = timeRange(oldest, g.items[0].at, now);
  }
  // Last: the key and the label above are read off the order in time.
  if (index) for (const g of groups) g.items = inStoryOrder(g.items, index);
  return groups;
}

// ───────────── inside a session ─────────────

const places = new WeakMap<BadgerIndex, Map<string, number>>();

/** Where each act and each beat comes: acts in their order, beats as the story tells them. Worked out once for each state of the story. */
function storyPlaces(index: BadgerIndex): Map<string, number> {
  const known = places.get(index);
  if (known) return known;
  const found = new Map<string, number>();
  // Odd data must not take the page down: without the places the rows are still sorted by collection and name.
  try {
    sortedActs(index).forEach((a, i) => found.set(a.id, i));
    for (const [id, at] of tellingRank(index)) found.set(id, at);
  } catch { found.clear(); }
  places.set(index, found);
  return found;
}

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const SCHEMA_ORDER = new Map<string, number>(COLLECTIONS.map((c, i) => [c.key, i]));
/** Acts, then beats, then the other collections as the schema lists them, then what belongs to none. */
const collectionRank = (type: CollectionKey | undefined): number =>
  (type === 'acts' ? -2 : type === 'beats' ? -1 : (type ? SCHEMA_ORDER.get(type) : undefined) ?? COLLECTIONS.length);

/**
 * The order to read one session in: the acts in order, the beats as the story tells them, then everything else
 * by collection and by name. An act or beat that is gone has no place any more and follows the ones that are there.
 */
export function inStoryOrder(items: QueueItem[], index: BadgerIndex): QueueItem[] {
  const at = storyPlaces(index);
  const place = (x: QueueItem): number => (x.type === 'acts' || x.type === 'beats' ? at.get(x.id) ?? Infinity : Infinity);
  return items.map((x) => ({ x, kind: collectionRank(x.type), place: place(x) }))
    .sort((a, b) => a.kind - b.kind || (a.place === b.place ? 0 : a.place - b.place) || names.compare(a.x.name, b.x.name) || (a.x.id < b.x.id ? -1 : a.x.id > b.x.id ? 1 : 0))
    .map((f) => f.x);
}

/** A session with more rows than this is read in parts, one for each collection. */
const LONG_SESSION = 20;

export interface QueuePart { type?: CollectionKey; label: string; items: QueueItem[] }

/** A long list in runs of one collection, each under that collection's name. A short one stays whole, without a name. */
export function collectionParts(items: QueueItem[]): QueuePart[] {
  if (items.length <= LONG_SESSION) return [{ label: '', items }];
  const parts: QueuePart[] = [];
  for (const x of items) {
    const last = parts[parts.length - 1];
    if (last && last.type === x.type) last.items.push(x);
    else parts.push({ type: x.type, label: x.type ? COLLECTION_BY_KEY[x.type].plural : 'Other', items: [x] });
  }
  return parts;
}

// ───────────── story parts ─────────────

/**
 * Every change under the act it belongs to, acts in story order, then what is tied to none.
 * `baselineOf` gives the last known version of an entry that is gone; `focusOn` the story focus on one act.
 */
export function groupByStory(
  items: QueueItem[], index: BadgerIndex, branch: string | null,
  baselineOf: (id: string) => Entity | null | undefined, focusOn: (act: string) => StoryFocus,
): QueueGroup[] {
  const { acts, position, actOf } = storyModel(index, branch);
  const live = acts.filter((a) => a.id).map((a) => ({ id: a.id, name: a.name, focus: focusOn(a.id) })).filter((a) => a.focus.active);
  const find = (id: string): Entity | undefined => index.byId.get(id) ?? baselineOf(id) ?? undefined;

  /** The act a beat is or was in, also when the beat is cut, deleted or in another branch. */
  const actOfBeat = (id: string): string => {
    const seen = new Set<string>();
    for (let cur = id; cur && !seen.has(cur); cur = asString(find(cur)?.parent)) {
      seen.add(cur);
      const act = actOf.get(cur) || asString(find(cur)?.act);
      if (live.some((a) => a.id === act)) return act;
    }
    return '';
  };
  /** What an entry's own fields say, for entries the story focus knows nothing about. */
  const ownBeats = (e: Entity): string[] => entityEdges(e).filter((x) => x.via === 'field' && find(x.to)?.type === 'beats').map((x) => x.to);
  const ownAct = (id: string): number => {
    const e = find(id);
    if (!e || e.type === 'acts') return -1;
    const named = e.type === 'beats' ? [actOfBeat(id)] : [asString(e.act), ...ownBeats(e).map(actOfBeat)];
    return live.findIndex((a) => named.includes(a.id));
  };
  const actAt = (id: string): number => {
    const type = index.byId.get(id)?.type;
    // The focus has no opinion on branches (always "in") nor on entries that are gone.
    if (type && type !== 'branches') for (const level of ['in', 'near'] as const) {
      const at = live.findIndex((a) => a.focus.level(id) === level);
      if (at >= 0) return at;
    }
    return ownAct(id);
  };
  /** Where in the act: the act itself first, then by the first beat it is part of, then the rest. */
  const place = (x: QueueItem, at: number): number => {
    const e = find(x.id);
    if (at < 0 || !e) return Infinity;
    if (e.type === 'acts') return -1;
    const beats = index.byId.has(x.id) ? beatsInvolving(x.id, index, branch) : e.type === 'beats' ? [asString(e.parent)] : ownBeats(e);
    return Math.min(Infinity, ...beats.filter((b) => live[at].focus.beats.has(b)).map((b) => position.get(b) ?? Infinity));
  };

  const filed = items.map((x) => { const at = actAt(x.id); return { x, at, place: place(x, at) }; });
  const inAct = (at: number): QueueItem[] =>
    filed.filter((f) => f.at === at).sort((a, b) => (a.place === b.place ? 0 : a.place - b.place)).map((f) => f.x);
  return [
    ...live.map((a, at): QueueGroup => ({ key: a.id, label: a.name, items: inAct(at) })),
    { key: '', label: 'Not tied to an act', items: inAct(-1) },
  ].filter((g) => g.items.length > 0);
}

// ───────────── the simple ones ─────────────

function timeBucket(at: string, now: number): string {
  const t = Date.parse(at);
  if (!Number.isFinite(t)) return 'Earlier';
  if (now - t < 3_600_000) return 'Last hour';
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const yesterday = new Date(midnight);
  yesterday.setDate(yesterday.getDate() - 1);
  if (t >= midnight) return 'Earlier today';
  if (t >= yesterday.getTime()) return 'Yesterday';
  return now - t < 7 * 86_400_000 ? 'This week' : 'Earlier';
}

/**
 * Groups in order of their newest change; items stay newest first. With `index`, the changes inside a session
 * are in story order instead: a session that wrote a whole act is then read from its first beat to its last.
 */
export function groupQueue(items: QueueItem[], by: Exclude<GroupBy, 'story'>, now: number, index?: BadgerIndex): QueueGroup[] {
  if (by === 'session') return groupSessions(items, now, index);
  const groups = new Map<string, QueueGroup>();
  for (const x of items) {
    const g = by === 'agent' ? { key: x.by, label: actorLabel(x.by), by: x.by }
      : by === 'collection' ? { key: x.type ?? '?', label: x.type ? COLLECTION_BY_KEY[x.type].plural : 'Other', type: x.type }
        : { key: timeBucket(x.at, now), label: timeBucket(x.at, now) };
    const found = groups.get(g.key);
    if (found) found.items.push(x);
    else groups.set(g.key, { ...g, items: [x] });
  }
  return [...groups.values()];
}

// ───────────── what is in a group ─────────────

const MAX_PARTS = 4;

/** "beat", "beats". Some collections have a page title for a plural ("Timeline"): those count by their singular. */
function noun(type: CollectionKey | undefined, n: number): string {
  if (!type) return n === 1 ? 'entry' : 'entries';
  const [one, many] = [COLLECTION_BY_KEY[type].singular.toLowerCase(), COLLECTION_BY_KEY[type].plural.toLowerCase()];
  if (n === 1) return one;
  return many !== one && many.startsWith(one.slice(0, -1)) ? many : `${one}s`;
}

const TOLD: [ChangeKind, string][] = [['created', 'Added'], ['updated', 'Changed'], ['deleted', 'Deleted']];

/** "Added 3 characters. Changed 2 beats and 1 place. Deleted 1 item." */
export function digest(items: QueueItem[]): string {
  // Each collection of each kind of change is one part; the first few are said, the rest are counted.
  const parts = TOLD.flatMap(([kind, verb]) => {
    const counts = new Map<CollectionKey | undefined, number>();
    for (const x of items) if (x.kind === kind) counts.set(x.type, (counts.get(x.type) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ verb, n, text: `${n} ${noun(type, n)}` }));
  });
  const said = parts.slice(0, MAX_PARTS);
  const more = parts.slice(MAX_PARTS).reduce((sum, p) => sum + p.n, 0);
  const told = TOLD.map(([, verb]) => said.filter((p) => p.verb === verb)).filter((list) => list.length > 0)
    .map((list) => `${list[0].verb} ${listed(list.map((p) => p.text))}.`);
  return [...told, ...(more ? [`And ${more} more.`] : [])].join(' ');
}
