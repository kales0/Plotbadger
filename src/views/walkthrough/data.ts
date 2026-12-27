// Data helpers shared by the Playthrough and Map views: the simulation, and small list edits on entries.

import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { Entity, Hue } from '../../../shared/types.ts';
import { patchEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { playthroughOf } from '../../story/changedInside.ts';
import type { Cinematics } from '../../story/cinematics.ts';

/** The simulated playthrough of the active branch. The same one that says which entries are a beat's own, so it is worked out once. */
export function usePlaythrough(): Playthrough {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  return playthroughOf(index, branch);
}

const NO_CINEMATICS: Entity[] = [];

/**
 * The cinematics of a beat: those that name it, and those that play the first time the player enters a place and are
 * first met here. Which beat that is, is decided once for every page (`beatOfCinematic` in story/cinematics.ts), so a
 * cinematic is on one beat only. `all` has both kinds in the order they play.
 */
export function cinematicsAt(step: PlayBeat, all: Cinematics): { own: Entity[]; entering: Entity[]; all: Entity[] } {
  const here = all.byBeat.get(step.beat.id) ?? NO_CINEMATICS;
  return { own: here.filter((c) => c.beat === step.beat.id), entering: here.filter((c) => c.beat !== step.beat.id), all: here };
}

/**
 * Act id -> its number, counted from 1 in story order as on the Flow page: every act of the story on show,
 * and an act that is hidden but still holds one of these beats.
 */
export function actNumbers(index: BadgerIndex, branch: string | null, steps: PlayBeat[]): Map<string, number> {
  const used = new Set(steps.map((s) => s.act ?? ''));
  const order = (a: Entity): number => (typeof a.order === 'number' ? a.order : 1e9);
  const acts = index.byType.acts
    .filter((a) => used.has(a.id) || (a.status !== 'cut' && inBranch(a, branch, index)))
    .sort((a, b) => order(a) - order(b) || asString(a.name).localeCompare(asString(b.name)));
  return new Map(acts.map((a, i) => [a.id, i + 1]));
}

/** What an item or a piece of intel is for, seen from the beat where the player gets it. */
export interface ThingUse {
  label: string;
  hue: Hue;
  /** It still matters after this beat. */
  carries: boolean;
}

/**
 * Worked out from what asks for it and what it points to: something only a puzzle or conversation of this beat
 * asks for is done with once that is, and something a later beat asks for, or that points to a secret, is carried on.
 */
export function thingUse(id: string, step: PlayBeat, index: BadgerIndex): ThingUse | undefined {
  const e = index.byId.get(id);
  if (!e) return undefined;
  if (e.redHerring === true) return { label: 'Red herring', hue: 'slate', carries: false };
  const live = (x: Entity | undefined): x is Entity => !!x && x.status !== 'cut';
  const users = [...new Set((index.in.get(id) ?? []).filter((x) => x.rel === 'requires').map((x) => x.from))].map((x) => index.byId.get(x)).filter(live);
  const here = (u: Entity): boolean => u.id === step.beat.id || step.puzzlesNowSolvable.includes(u.id) || step.puzzlesWaiting.some((p) => p.id === u.id) || step.dialogues.some((d) => d.id === u.id);
  const secrets = asStrings(e.pointsTo).filter((s) => live(index.byId.get(s)));
  if (secrets.length || users.some((u) => !here(u))) return { label: 'Carries forward', hue: 'lavender', carries: true };
  if (users.some((u) => u.type === 'puzzles')) return { label: 'For a puzzle here', hue: 'sky', carries: false };
  if (users.some((u) => u.id === step.beat.id)) return { label: 'To move on', hue: 'mint', carries: false };
  if (users.length) return { label: 'For a conversation here', hue: 'teal', carries: false };
  return { label: 'No use recorded', hue: 'slate', carries: false };
}

export const liveEntity = (id: string): Entity | undefined => useBadger.getState().entities[id];
export const nameOf = (index: BadgerIndex, id: string): string => asString(index.byId.get(id)?.name) || id;

export function patch(id: string, fields: Record<string, unknown>): void {
  void patchEntity(id, fields).catch(() => undefined);
}

/** Save a list field; an empty list removes the key. */
export const setList = (id: string, key: string, ids: string[]): void => patch(id, { [key]: ids.length ? ids : null });

/** The current list with `add` appended and `drop` removed, or null when empty: ready to patch. */
export function listWith(id: string, key: string, add: string[], drop: string[] = []): string[] | null {
  const next = [...new Set([...asStrings(liveEntity(id)?.[key]).filter((x) => !drop.includes(x)), ...add])];
  return next.length ? next : null;
}
