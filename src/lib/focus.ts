// The story focus: one act or one beat the whole tool is looking at. It stays on from page to page. What belongs
// to it comes first at full strength, the rest is sorted below and faded; nothing is ever hidden by it.
// The Changes switch (changes.ts) works the same way: with it on, an entry must also carry a change that is not
// accepted yet. `useViewFocus` is the two together, and what pages sort and fade by; `useStoryFocus` is the act or beat alone.

import { useEffect, useMemo } from 'react';
import type { RefObject } from 'react';
import type { ReviewMark } from '../../shared/types.ts';
import type { BadgerIndex } from '../../shared/graph.ts';
import { inBranch } from '../../shared/graph.ts';
import { beatsInvolving } from '../story/appearances.ts';
import { beatEntries } from '../story/changedInside.ts';
import { enteringBeat } from '../story/loose.ts';
import { storyModel } from '../story/storyModel.ts';
import { readMarks } from '../views/review/changed.ts';
import { useReviewing } from './changes.ts';
import { setPref, usePref } from './prefs.ts';
import { useBadger } from './store.ts';
import { asString, remPx } from './util.ts';

export type FocusTarget = { kind: 'act' | 'beat'; id: string } | null;
/** in: part of it · near: connected to something that is · out: everything else */
export type FocusLevel = 'in' | 'near' | 'out';

export interface StoryFocus {
  active: boolean;
  /** Only what carries a change is in it. */
  changes: boolean;
  /** Name of the act or beat; '' when inactive. */
  label: string;
  /** What the line above the entries that are out says. */
  rest: string;
  /** "3 in Act 1", "3 changed" */
  tell(n: number): string;
  /** The beats in focus: an act's beats and their moments, or a beat and its moments. With `changes`, those of them that changed. */
  beats: ReadonlySet<string>;
  /** 'in' for everything when inactive. */
  level(id: string): FocusLevel;
  /** 0 in, 1 near, 2 out. */
  rank(id: string): number;
  /** Stable: in first, then near, then out. The same array comes back when inactive. */
  sort<T extends { id: string }>(items: T[]): T[];
}

const KEY = 'focus';
const RANK: Record<FocusLevel, number> = { in: 0, near: 1, out: 2 };

function make(what: Pick<StoryFocus, 'changes' | 'label' | 'rest' | 'tell' | 'beats' | 'level'>): StoryFocus {
  const rank = (id: string): number => RANK[what.level(id)];
  return {
    active: true, ...what, rank,
    sort: (items) => items.map((item) => ({ item, at: rank(item.id) })).sort((a, b) => a.at - b.at).map((x) => x.item),
  };
}

const NONE: StoryFocus = { active: false, changes: false, label: '', rest: '', tell: () => '', beats: new Set(), level: () => 'in', rank: () => 0, sort: (items) => items };

/** The beats a target stands for in this branch, moments included. undefined = the target is not there. */
function beatsOf(target: NonNullable<FocusTarget>, index: BadgerIndex, branch: string | null): Set<string> | undefined {
  const { acts, position, actOf } = storyModel(index, branch);
  const found = new Set<string>();
  if (target.kind === 'act') {
    if (!acts.some((a) => a.id === target.id)) return undefined;
    for (const [beat, act] of actOf) if (act === target.id) found.add(beat);
  } else {
    if (!position.has(target.id)) return undefined;
    found.add(target.id);
  }
  // Whatever happens inside one of these beats belongs with it.
  for (const id of position.keys()) {
    const path: string[] = [];
    for (let cur = id; cur && position.has(cur) && !path.includes(cur); cur = asString(index.byId.get(cur)?.parent)) {
      if (found.has(cur)) { for (const x of path) found.add(x); break; }
      path.push(cur);
    }
  }
  return found;
}

function levelsOf(target: NonNullable<FocusTarget>, beats: ReadonlySet<string>, index: BadgerIndex, branch: string | null): Map<string, FocusLevel> {
  const levels = new Map<string, FocusLevel>();
  const sources: string[] = [];
  const { actOf } = storyModel(index, branch);
  const homes = new Set([...beats].map((b) => actOf.get(b)));
  for (const e of index.byId.values()) {
    if (e.type === 'branches') continue;                                  // always in
    const inside = e.type === 'beats' ? beats.has(e.id)
      : e.type === 'acts' ? (target.kind === 'act' ? e.id === target.id : homes.has(e.id))   // not every act that mentions one of these beats
        // In the act because a beat of it involves this entry (a cinematic also by being first met there), or because the entry is placed in the act itself.
        : beatsInvolving(e.id, index).some((b) => beats.has(b)) || beats.has(enteringBeat(e, index, branch) ?? '') || (target.kind === 'act' && (index.out.get(e.id) ?? []).some((edge) => edge.to === target.id));
    levels.set(e.id, inside ? 'in' : 'out');
    if (inside && e.type !== 'beats' && e.type !== 'acts' && e.status !== 'cut' && inBranch(e, branch, index)) sources.push(e.id);
  }
  const near = (id: string) => {
    const type = index.byId.get(id)?.type;
    // The other beats and acts are what the focus sets apart: sharing a character does not bring them closer.
    if (type !== 'beats' && type !== 'acts' && levels.get(id) === 'out') levels.set(id, 'near');
  };
  // A beat the focused one is a moment of is its setting.
  for (const id of beats) {
    for (let cur = asString(index.byId.get(id)?.parent); levels.get(cur) === 'out'; cur = asString(index.byId.get(cur)?.parent)) levels.set(cur, 'near');
  }
  for (const id of sources) {
    for (const edge of index.out.get(id) ?? []) near(edge.to);
    for (const edge of index.in.get(id) ?? []) near(edge.from);
  }
  return levels;
}

const cache = new WeakMap<BadgerIndex, Map<string, StoryFocus>>();
const last = new Map<string, { sig: string; focus: StoryFocus }>();

/**
 * The focus for one state of the story, worked out once and shared by everything on the page. The same object
 * comes back until something about it changes, so an edit elsewhere does not redraw every list.
 */
export function storyFocus(target: FocusTarget, index: BadgerIndex, branch: string | null): StoryFocus {
  if (!target) return NONE;
  let known = cache.get(index);
  if (!known) cache.set(index, (known = new Map()));
  const key = `${branch ?? ''}|${target.kind}|${target.id}`;
  let focus = known.get(key);
  if (!focus) {
    const beats = beatsOf(target, index, branch);
    if (!beats) focus = NONE;
    else {
      const label = asString(index.byId.get(target.id)?.name) || target.id;
      const levels = levelsOf(target, beats, index, branch);
      const sig = JSON.stringify([key, label, [...beats], [...levels]]);
      const before = last.get(key);
      focus = before?.sig === sig ? before.focus
        : make({ changes: false, label, rest: `Not in ${label}`, tell: (n) => `${n} in ${label}`, beats, level: (id) => levels.get(id) ?? 'in' });
      if (focus !== before?.focus) last.set(key, { sig, focus });
    }
    known.set(key, focus);
  }
  return focus;
}

const views = new WeakMap<BadgerIndex, Map<string, { review: object; focus: StoryFocus }>>();
const lastView = new Map<string, { sig: string; story: StoryFocus; focus: StoryFocus }>();

const NO_BEATS: readonly string[] = [];

/** An entry of a kind where nothing changed: not faded, and not counted as changed either. */
const unchanged = (level: FocusLevel): FocusLevel => (level === 'in' ? 'near' : level);

/** The story focus narrowed to what carries a change, shared and kept the same way. With nothing to review it is the story focus itself. */
export function viewFocus(target: FocusTarget, reviewing: boolean, index: BadgerIndex, branch: string | null, review: Record<string, ReviewMark>): StoryFocus {
  const story = storyFocus(target, index, branch);
  if (!reviewing) return story;
  let known = views.get(index);
  if (!known) views.set(index, (known = new Map()));
  const key = `${branch ?? ''}|${target?.kind ?? ''}|${target?.id ?? ''}`;
  const hit = known.get(key);
  if (hit?.review === review) return hit.focus;
  const marked = new Set([...readMarks(review).live.keys()].filter((id) => index.byId.has(id)));
  let focus = story;
  if (marked.size) {
    // A beat fades together with the moments inside it, so one that holds a change must not fade.
    const around = new Set<string>();
    const above = (beat: string) => { for (let cur = beat; index.byId.has(cur) && !around.has(cur); cur = asString(index.byId.get(cur)?.parent)) around.add(cur); };
    for (const id of marked) {
      const e = index.byId.get(id);
      if (!e || e.type === 'acts' || e.type === 'branches') continue;
      if (e.type === 'beats') {
        if (story.level(id) !== 'out') above(asString(e.parent));
        continue;
      }
      // The same goes for a beat that has a changed entry of its own: the change is read there. Which entries those
      // are is the rule the pages count "changed inside" by.
      for (const beat of beatEntries(index, branch).byEntry.get(id) ?? NO_BEATS) if (story.level(beat) !== 'out') above(beat);
    }
    const kinds = new Set<string>([...marked].map((id) => index.byId.get(id)?.type ?? ''));
    const { position } = storyModel(index, branch);
    const beats = new Set([...marked].filter((id) => position.has(id) && (!story.active || story.beats.has(id))));
    const sig = JSON.stringify([[...marked], [...around], [...beats]]);
    const before = lastView.get(key);
    const { label } = story;
    focus = before?.sig === sig && before.story === story ? before.focus : make({
      changes: true, label, beats,
      rest: story.active ? 'Everything else' : 'Not changed',
      tell: (n) => `${n} changed${label && ` in ${label}`}`,
      // Only kinds of entry that have a change among them are sorted and faded: a list where nothing changed
      // stays as it is, instead of fading from top to bottom.
      level: (id) => (marked.has(id) ? story.level(id) : around.has(id) ? 'near' : kinds.has(index.byId.get(id)?.type ?? '') ? 'out' : unchanged(story.level(id))),
    });
    if (focus !== before?.focus) lastView.set(key, { sig, story, focus });
  }
  known.set(key, { review, focus });
  return focus;
}

/** The beats to light up on the story line. undefined = the line as it is, because no beat is among what changed. */
export const litBeats = (focus: StoryFocus): string[] | undefined => (focus.active && (focus.beats.size || !focus.changes) ? [...focus.beats] : undefined);

/** In a list sorted by focus: where "Not in …" goes, i.e. the first entry that is out. -1 when all of it is on one side. */
export function focusCut(items: { id: string }[], focus: StoryFocus): number {
  if (!focus.active) return -1;
  const at = items.findIndex((x) => focus.level(x.id) === 'out');
  return at > 0 ? at : -1;
}

export interface FocusTree<T> {
  /** The same entries, those that are in focus or hold something that is before the others. */
  items: T[];
  /** Best rank of an entry and everything inside it. */
  best: (id: string) => number;
}

/** Sorting for nested lists: a place with a room in focus must come up along with that room. */
export function focusTree<T extends { id: string }>(items: T[], focus: StoryFocus, parentOf: (item: T) => string): FocusTree<T> {
  if (!focus.active) return { items, best: () => 0 };
  const parents = new Map(items.map((x) => [x.id, parentOf(x)]));
  const best = new Map<string, number>();
  for (const { id } of items) {
    const rank = focus.rank(id);
    const seen = new Set<string>();
    for (let cur: string | undefined = id; cur && parents.has(cur) && !seen.has(cur); cur = parents.get(cur)) {
      seen.add(cur);
      best.set(cur, Math.min(best.get(cur) ?? 2, rank));
    }
  }
  const of = (id: string): number => best.get(id) ?? focus.rank(id);
  return { items: [...items].sort((a, b) => of(a.id) - of(b.id)), best: of };
}

/** What was picked, whether or not it exists in the branch on show. Remembered per project. */
export function useFocusTarget(): FocusTarget {
  const [saved] = usePref<FocusTarget>(KEY, null);
  return saved && typeof saved === 'object' && (saved.kind === 'act' || saved.kind === 'beat') && typeof saved.id === 'string' && saved.id ? saved : null;
}

export function setFocusTarget(target: FocusTarget): void {
  setPref(KEY, target ?? undefined);
}

/** The focus in effect. Inactive when nothing is picked, or what was picked is not in the story on show. */
export function useStoryFocus(): StoryFocus {
  const target = useFocusTarget();
  const index = useBadger((s) => s.index);
  const branch = useBadger((s) => s.activeBranch);
  return useMemo(() => storyFocus(target, index, branch), [target, index, branch]);
}

/** What pages sort and fade by: the story focus and the Changes switch together. */
export function useViewFocus(): StoryFocus {
  const target = useFocusTarget();
  const reviewing = useReviewing();
  return useBadger((s) => viewFocus(target, reviewing, s.index, s.activeBranch, s.review));
}

/** The Changes switch alone, for pages the story focus has no part in. */
export function useChangeFocus(): StoryFocus {
  const reviewing = useReviewing();
  return useBadger((s) => viewFocus(null, reviewing, s.index, s.activeBranch, s.review));
}

/** One entry's level, for memoised rows and nodes: they draw again only when it changes. */
export function useFocusLevel(id: string): FocusLevel {
  const target = useFocusTarget();
  const reviewing = useReviewing();
  return useBadger((s) => viewFocus(target, reviewing, s.index, s.activeBranch, s.review).level(id));
}

/**
 * Class name that fades one card. `dim` is for views that fade cards for reasons of their own (a selection, a search):
 * true and false both win over the focus, undefined follows it.
 */
export function useFocusFade(id: string, dim?: boolean): string | false {
  const level = useFocusLevel(id);
  return dim === undefined ? level === 'out' && 'is-unfocused' : dim && 'is-dim';
}

/** For views that lay beats out sideways: brings the first beat in focus to the left edge whenever the focus changes. */
export function useFocusScroll(box: RefObject<HTMLElement | null>, attribute: string, beats: { id: string }[], focus: StoryFocus, insetRem = 0): void {
  const first = focus.active ? beats.find((b) => focus.beats.has(b.id))?.id : undefined;
  useEffect(() => {
    const el = box.current;
    const beat = el && first ? el.querySelector(`[${attribute}="${CSS.escape(first)}"]`) : null;
    if (el && beat) el.scrollLeft += beat.getBoundingClientRect().left - el.getBoundingClientRect().left - insetRem * remPx();
  }, [box, attribute, first, focus.label, insetRem]);
}
