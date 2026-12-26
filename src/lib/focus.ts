// The story focus: one act or one beat the whole tool is looking at. It stays on from page to page. What belongs
// to it comes first at full strength, the rest is sorted below and faded; nothing is ever hidden by it.

import { useEffect, useMemo } from 'react';
import type { RefObject } from 'react';
import type { BadgerIndex } from '../../shared/graph.ts';
import { inBranch } from '../../shared/graph.ts';
import { beatsInvolving } from '../story/appearances.ts';
import { storyModel } from '../story/storyModel.ts';
import { setPref, usePref } from './prefs.ts';
import { useBadger } from './store.ts';
import { asString, remPx } from './util.ts';

export type FocusTarget = { kind: 'act' | 'beat'; id: string } | null;
/** in: part of it · near: connected to something that is · out: everything else */
export type FocusLevel = 'in' | 'near' | 'out';

export interface StoryFocus {
  active: boolean;
  /** Name of the act or beat; '' when inactive. */
  label: string;
  /** The beats in focus: an act's beats and their moments, or a beat and its moments. */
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

function make(label: string, beats: ReadonlySet<string>, levels: ReadonlyMap<string, FocusLevel>): StoryFocus {
  const level = (id: string): FocusLevel => levels.get(id) ?? 'in';
  const rank = (id: string): number => RANK[level(id)];
  return {
    active: true, label, beats, level, rank,
    sort: (items) => items.map((item) => ({ item, at: rank(item.id) })).sort((a, b) => a.at - b.at).map((x) => x.item),
  };
}

const NONE: StoryFocus = { active: false, label: '', beats: new Set(), level: () => 'in', rank: () => 0, sort: (items) => items };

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
        // In the act because a beat of it involves this entry, or because the entry is placed in the act itself.
        : beatsInvolving(e.id, index).some((b) => beats.has(b)) || (target.kind === 'act' && (index.out.get(e.id) ?? []).some((edge) => edge.to === target.id));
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
      focus = before?.sig === sig ? before.focus : make(label, beats, levels);
      if (focus !== before?.focus) last.set(key, { sig, focus });
    }
    known.set(key, focus);
  }
  return focus;
}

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

/** One entry's level, for memoised rows and nodes: they draw again only when it changes. */
export function useFocusLevel(id: string): FocusLevel {
  const target = useFocusTarget();
  return useBadger((s) => storyFocus(target, s.index, s.activeBranch).level(id));
}

/**
 * Class name that fades one card. `dim` is for views that fade cards for reasons of their own (a selection, a search):
 * true and false both win over the story focus, undefined follows it.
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
