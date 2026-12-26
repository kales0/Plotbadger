// The change log as the feed shows it: entries merged, filtered, grouped by day and by burst.

import type { ActivityEntry, CollectionKey, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, collectionOfId } from '../../../shared/schema.ts';
import { plural } from '../../lib/util.ts';

export type Verb = 'created' | 'changed' | 'removed' | 'restored';

export const VERBS: { value: Verb; label: string; hue: Hue }[] = [
  { value: 'created', label: 'Created', hue: 'mint' },
  { value: 'changed', label: 'Changed', hue: 'sky' },
  { value: 'removed', label: 'Removed', hue: 'coral' },
  { value: 'restored', label: 'Restored', hue: 'lilac' },
];

const BY_OP: Record<ActivityEntry['op'], Verb> = { create: 'created', update: 'changed', project: 'changed', delete: 'removed', restore: 'restored' };
export const verbOf = (a: Pick<ActivityEntry, 'op'>): Verb => BY_OP[a.op] ?? 'changed';

/** 'project' for the project page, otherwise the collection. */
export const typeOf = (a: Pick<ActivityEntry, 'op' | 'type' | 'id'>): CollectionKey | 'project' | undefined =>
  (a.op === 'project' || a.id === 'project' ? 'project' : a.type && COLLECTION_BY_KEY[a.type] ? a.type : collectionOfId(a.id)?.key);

/** Union of the live log and older pages, newest first. */
export function mergeLog(live: ActivityEntry[], older: ActivityEntry[]): ActivityEntry[] {
  const seen = new Set<string>();
  return [...live, ...older]
    .filter((a) => a?.entryId && typeof a.at === 'string' && !seen.has(a.entryId) && seen.add(a.entryId))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export type Range = 'today' | '7' | '30' | 'all';

/** ISO time the range starts at, or '' for everything. */
export function rangeStart(range: Range, now: number): string {
  if (range === 'all') return '';
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (range !== 'today') d.setDate(d.getDate() - (Number(range) - 1));
  return d.toISOString();
}

export interface Burst { key: string; by: string; entries: ActivityEntry[] }
export interface Day { key: string; label: string; bursts: Burst[] }

const GAP_MS = 5 * 60_000;

export function dayLabel(at: string, now: number): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return 'Undated';
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function clock(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** Consecutive changes by one author, no more than five minutes apart, belong together. */
export function groupLog(entries: ActivityEntry[], now: number): Day[] {
  const days: Day[] = [];
  for (const a of entries) {
    const label = dayLabel(a.at, now);
    let day = days[days.length - 1];
    if (!day || day.label !== label) days.push(day = { key: a.at.slice(0, 10) + label, label, bursts: [] });
    const burst = day.bursts[day.bursts.length - 1];
    const last = burst?.entries[burst.entries.length - 1];
    if (last && burst.by === a.by && Date.parse(last.at) - Date.parse(a.at) <= GAP_MS) {
      burst.entries.push(a);
      burst.key = a.entryId; // the oldest entry: stays the same while new ones arrive on top
    } else day.bursts.push({ key: a.entryId, by: a.by, entries: [a] });
  }
  return days;
}

/** "created 4 entries, changed 9" */
export function summarise(entries: ActivityEntry[]): string {
  const story = entries.filter((a) => typeOf(a) !== 'project');
  const parts = VERBS.map(({ value }) => ({ value, n: new Set(story.filter((a) => verbOf(a) === value).map((a) => a.id)).size })).filter((x) => x.n);
  const told = parts.map((x, i) => `${x.value} ${i === 0 ? plural(x.n, 'entry', 'entries') : x.n}`);
  if (story.length < entries.length) told.push('changed the project bible');
  return told.join(', ');
}

/** How long a burst lasted, or '' for less than a minute. */
export function lasted(entries: ActivityEntry[]): string {
  const min = Math.round((Date.parse(entries[0].at) - Date.parse(entries[entries.length - 1].at)) / 60_000);
  if (!(min >= 1)) return '';
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
}
