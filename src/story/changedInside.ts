// Which entries are a beat's own, as the beat's page draws them, and how many of them carry a change that nobody
// has reviewed yet. One rule for every page: the list and the pane of the Beats page, the cards on Flow, and what
// the Changes switch leaves at full strength (lib/focus.ts).

import type { Entity, ReviewMark } from '../../shared/types.ts';
import { inBranch } from '../../shared/graph.ts';
import type { BadgerIndex } from '../../shared/graph.ts';
import { simulatePlaythrough } from '../../shared/playthrough.ts';
import type { PlayDialogue, Playthrough } from '../../shared/playthrough.ts';
import { useBadger } from '../lib/store.ts';
import { asString, asStrings } from '../lib/util.ts';
import { readMarks } from '../views/review/changed.ts';
import { cinematicsIn } from './cinematics.ts';

const NONE: readonly string[] = [];

// The index is replaced whenever entries change, so results can be kept per index and branch.
const plays = new WeakMap<BadgerIndex, Map<string, Playthrough>>();

/** The simulated playthrough of a branch (null = every branch), worked out once for each state of the story. */
export function playthroughOf(index: BadgerIndex, branch: string | null): Playthrough {
  let byBranch = plays.get(index);
  if (!byBranch) plays.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  let play = byBranch.get(key);
  if (!play) byBranch.set(key, (play = simulatePlaythrough(index, branch)));
  return play;
}

export interface BeatEntries {
  /** Beat id -> the entries that are the beat's own. */
  byBeat: ReadonlyMap<string, readonly string[]>;
  /** The other way round: entry id -> the beats it is one of the own entries of. */
  byEntry: ReadonlyMap<string, readonly string[]>;
}

const known = new WeakMap<BadgerIndex, Map<string, BeatEntries>>();

/** Something in the conversation can be said for the first time at this beat. */
const hasNew = (d: PlayDialogue): boolean => d.exchanges.some((x) => x.state === 'new');

/**
 * The entries of every beat of a branch that are the beat's own, the ones its page has a picture or a row for:
 * its places and the locked rooms in them, the people in it, the items and intel first found there or belonging to it
 * and still out of reach, the puzzles met there, the conversations that start or go on there, what it reveals, and
 * its cinematics. Left out is what is only carried along from an earlier beat: an item or intel that was within reach
 * before, and a conversation or unsolved puzzle that was already there in the beat before with nothing new in it
 * (unless it names this beat). What a beat asks for before the story moves on is not its own either.
 */
export function beatEntries(index: BadgerIndex, branch: string | null): BeatEntries {
  let byBranch = known.get(index);
  if (!byBranch) known.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  const hit = byBranch.get(key);
  if (hit) return hit;

  const play = playthroughOf(index, branch);
  const cinematics = cinematicsIn(index, branch).byBeat;
  const live = (e: Entity | undefined): e is Entity => !!e && e.status !== 'cut' && inBranch(e, branch, index);
  /** Beat id -> the items and intel that name it as where they are found. */
  const found = new Map<string, string[]>();
  for (const e of [...index.byType.items, ...index.byType.clues]) {
    const beat = asString(e.type === 'items' ? e.obtainedIn : e.beat);
    if (beat) found.set(beat, [...(found.get(beat) ?? []), e.id]);
  }

  const byBeat = new Map<string, readonly string[]>();
  const byEntry = new Map<string, string[]>();
  play.beats.forEach((step, i) => {
    const { beat } = step;
    const before = play.beats[i - 1];
    const talkedBefore = new Set(before?.dialogues.map((d) => d.id));
    const waitedBefore = new Set(before?.puzzlesWaiting.map((p) => p.id));
    const talks = step.dialogues.filter((d) => !talkedBefore.has(d.id) || hasNew(d) || asString(index.byId.get(d.id)?.beat) === beat.id);
    const listed = asStrings(beat.puzzles);
    const waits = step.puzzlesWaiting.filter((p) => !waitedBefore.has(p.id) || listed.includes(p.id) || asString(index.byId.get(p.id)?.beat) === beat.id);
    const outOfReach = [...asStrings(beat.items), ...asStrings(beat.clues), ...(found.get(beat.id) ?? [])]
      .filter((id) => (play.obtained.get(id)?.index ?? Infinity) > step.index);
    const own = [...new Set([
      ...step.places, ...step.lockedPlaces.filter((l) => !l.inside).map((l) => l.id),
      ...asStrings(beat.characters).filter((id) => index.byId.get(id)?.type === 'characters'), ...talks.flatMap((d) => (d.character ? [d.character] : [])),
      ...talks.map((d) => d.id),
      ...step.itemsNowObtainable, ...step.cluesNowObtainable, ...step.flavorNowObtainable, ...outOfReach,
      ...step.puzzlesNowSolvable, ...waits.map((p) => p.id),
      ...step.secretsRevealed,
      ...(cinematics.get(beat.id) ?? []).map((c) => c.id),
    ])].filter((id) => id !== beat.id && live(index.byId.get(id)));
    byBeat.set(beat.id, own);
    for (const id of own) {
      const beats = byEntry.get(id);
      if (beats) beats.push(beat.id); else byEntry.set(id, [beat.id]);
    }
  });
  const all: BeatEntries = { byBeat, byEntry };
  byBranch.set(key, all);
  return all;
}

/** The number of a beat's own entries (see `beatEntries`) with a review mark. The beat's own mark is not counted: its row shows that one. */
export function changedInside(beatId: string, index: BadgerIndex, branch: string | null, review: Record<string, ReviewMark>): number {
  const { live } = readMarks(review);
  if (!live.size) return 0;
  return (beatEntries(index, branch).byBeat.get(beatId) ?? NONE).filter((id) => live.has(id)).length;
}

/** The same for a row or a card, whether or not the Changes switch is on. */
export function useChangedInside(beatId: string): number {
  return useBadger((s) => changedInside(beatId, s.index, s.activeBranch, s.review));
}
