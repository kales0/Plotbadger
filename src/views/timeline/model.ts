// Reading events defensively, ordering them in time, and following "leads to" lines.

import type { Beat, Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { withDescendants } from '../../../shared/access.ts';
import { asNumber, asString, asStrings } from '../../lib/util.ts';

export interface Track { key: string; label: string; hue: Hue }

const TRACK_FIELD = COLLECTION_BY_KEY.events.fields.find((f) => f.key === 'track');

/** The three lanes, in the order of the schema. */
export const TRACKS: Track[] = (TRACK_FIELD?.options ?? []).map((o) => ({ key: o.value, label: o.label, hue: o.hue ?? 'slate' }));
/** Events whose track is missing or unknown still have to be visible somewhere. */
export const NO_TRACK: Track = { key: '', label: 'No track', hue: 'slate' };
export const STORY_TRACK = 'story';

export const trackOf = (key: string): Track => TRACKS.find((t) => t.key === key) ?? NO_TRACK;

export interface Ev {
  id: string;
  entity: Entity;
  name: string;
  /** Track key, '' when missing or unknown. */
  track: string;
  year?: number;
  sort?: number;
  when: string;
  causes: string[];
  participants: string[];
  location: string;
  learnedIn: string;
  cut: boolean;
}

/** Unchanged entries keep their object identity in the store, so their reading (and their card) can be reused. */
const cache = new WeakMap<Entity, Ev>();

export function readEvent(e: Entity): Ev {
  const known = cache.get(e);
  if (known) return known;
  const track = asString(e.track);
  const ev: Ev = {
    id: e.id,
    entity: e,
    name: asString(e.name) || e.id,
    track: TRACKS.some((t) => t.key === track) ? track : '',
    year: asNumber(e.year),
    sort: asNumber(e.sort),
    when: asString(e.when).trim(),
    causes: [...new Set(asStrings(e.causes))].filter((id) => id !== e.id),
    participants: [...new Set(asStrings(e.participants))],
    location: asString(e.location),
    learnedIn: asString(e.learnedIn),
    cut: e.status === 'cut',
  };
  cache.set(e, ev);
  return ev;
}

/** "winter 1871", "night two, 1893", "1893", "Before the game · undated" or "Undated". */
export function whenLabel(ev: Ev): string {
  if (ev.year === undefined) return ev.when ? `${ev.when} · undated` : 'Undated';
  const year = String(ev.year);
  if (!ev.when) return year;
  return ev.when.includes(year) ? ev.when : `${ev.when}, ${year}`;
}

const byNumber = (a: number, b: number): number => (a === b ? 0 : a < b ? -1 : 1);

/** Oldest first. Undated events come before dated ones, except during the game, where they come after. */
export function byTime(a: Ev, b: Ev): number {
  const year = (e: Ev) => e.year ?? (e.track === STORY_TRACK ? Infinity : -Infinity);
  const lane = (e: Ev) => (e.track ? TRACKS.findIndex((t) => t.key === e.track) : TRACKS.length);
  return byNumber(year(a), year(b)) || byNumber(a.sort ?? Infinity, b.sort ?? Infinity) || lane(a) - lane(b) || a.name.localeCompare(b.name);
}

/** Same rule as the "event-order" check: both dated, and the cause comes later than its effect. */
export function isBackwards(cause: Ev, effect: Ev): boolean {
  if (cause.year === undefined || effect.year === undefined) return false;
  if (effect.year !== cause.year) return effect.year < cause.year;
  return cause.sort !== undefined && effect.sort !== undefined && effect.sort < cause.sort;
}

export interface Line { key: string; from: string; to: string; backwards: boolean }

/** Every "leads to" line whose two ends are on show. */
export function linesOf(events: Ev[], beatIds: Set<string>): Line[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const out: Line[] = [];
  for (const e of events) {
    for (const to of e.causes) {
      const effect = byId.get(to);
      if (effect || beatIds.has(to)) out.push({ key: `${e.id}>${to}`, from: e.id, to, backwards: !!effect && isBackwards(e, effect) });
    }
  }
  return out;
}

/** The entry plus everything that led to it and everything it leads to. */
export function chainOf(id: string, lines: Line[]): Set<string> {
  const next = new Map<string, string[]>();
  const prev = new Map<string, string[]>();
  for (const l of lines) {
    next.set(l.from, [...(next.get(l.from) ?? []), l.to]);
    prev.set(l.to, [...(prev.get(l.to) ?? []), l.from]);
  }
  const walk = (links: Map<string, string[]>): Set<string> => {
    const seen = new Set([id]);
    for (const cur of seen) for (const x of links.get(cur) ?? []) seen.add(x); // a Set grows while it is walked
    return seen;
  };
  return new Set([...walk(prev), ...walk(next)]);
}

// ───────────────────────── filters ─────────────────────────

export interface Filters {
  /** Tracks switched off. */
  hidden: string[];
  people: string[];
  places: string[];
  status: string[];
  learned: '' | 'yes' | 'no';
  cut: boolean;
}

export const NO_FILTERS: Filters = { hidden: [], people: [], places: [], status: [], learned: '', cut: false };

export function reviveFilters(saved: Partial<Filters> | null): Filters {
  return {
    hidden: asStrings(saved?.hidden), people: asStrings(saved?.people), places: asStrings(saved?.places), status: asStrings(saved?.status),
    learned: saved?.learned === 'yes' || saved?.learned === 'no' ? saved.learned : '', cut: saved?.cut === true,
  };
}

export function filterEvents(events: Ev[], f: Filters, query: string, index: BadgerIndex): Ev[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const places = new Set(f.places.flatMap((id) => withDescendants(id, index)));
  const nameOf = (id: string) => asString(index.byId.get(id)?.name);
  return events.filter((e) => {
    if (e.cut && !f.cut && !f.status.includes('cut')) return false;
    if (f.hidden.includes(e.track)) return false;
    if (f.people.length && !f.people.some((id) => e.participants.includes(id))) return false;
    if (places.size && !places.has(e.location)) return false;
    if (f.status.length && !f.status.includes(asString(e.entity.status) || 'seed')) return false;
    if (f.learned && (f.learned === 'yes') !== !!e.learnedIn) return false;
    if (!words.length) return true;
    const text = [e.name, e.when, e.year ?? '', asString(e.entity.summary), asString(e.entity.body), asString(e.entity.knownTo), asStrings(e.entity.tags).join(' '), e.participants.map(nameOf).join(' '), nameOf(e.location)].join(' ').toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

// ───────────────────────── beats by act ─────────────────────────

export interface ActColumn { key: string; act?: Entity; beats: Beat[] }

function actIdOf(beat: Beat, index: BadgerIndex): string {
  const seen = new Set<string>();
  let cur: Entity | undefined = beat;
  while (cur && cur.type === 'beats' && !seen.has(cur.id)) {
    if (asString(cur.act)) return asString(cur.act);
    seen.add(cur.id);
    cur = index.byId.get(asString(cur.parent));
  }
  return '';
}

/** Acts in order, each with its beats in telling order. Acts without beats are kept: the story passes through them too. */
export function beatsByAct(beats: Beat[], acts: Entity[], index: BadgerIndex): ActColumn[] {
  const live = acts.filter((a) => a.status !== 'cut')
    .sort((a, b) => byNumber(asNumber(a.order) ?? Infinity, asNumber(b.order) ?? Infinity) || asString(a.name).localeCompare(asString(b.name)));
  const columns: ActColumn[] = live.map((act) => ({ key: act.id, act, beats: [] }));
  const loose: ActColumn = { key: '', beats: [] };
  for (const b of beats) (columns.find((c) => c.key === actIdOf(b, index)) ?? loose).beats.push(b);
  return loose.beats.length ? [...columns, loose] : columns;
}
