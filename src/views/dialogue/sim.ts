// "Try it": what the player can say at this point, given what they have and what was already said. Pure.

import { collectionOfId } from '../../../shared/schema.ts';
import { asString, asStrings } from '../../lib/util.ts';
import type { Tree, Twig } from './tree.ts';

export interface Said { key: string; got: string[] }
export interface Sim {
  have: string[];
  /** Story point; null = the conversation's own "available from". */
  beat: string | null;
  said: Said[];
}
export const NEW_SIM: Sim = { have: [], beat: null, said: [] };

export type Mark = 'said' | 'open' | 'locked' | 'later';
/** The state of an exchange in words, wherever "Try it" shows it. */
export const MARK_WORDS: Record<Mark, string> = { said: 'Said', open: 'Can be said now', locked: 'Locked', later: 'Not reached yet' };
/** What to call the list of requirements: they lock the exchange until "Try it" shows them met. */
export const needsLabel = (mark?: Mark): string => (mark && mark !== 'locked' ? 'Needs' : 'Locked, needs');

export interface Standing {
  open: Twig[];
  locked: { twig: Twig; missing: string[] }[];
  marks: Map<string, Mark>;
}

export const isBeat = (id: string): boolean => collectionOfId(id)?.key === 'beats';

/** Story points are passed once the chosen beat is at or after them. */
export function reached(beat: string, now: string, place: Map<string, number>): boolean {
  if (!now) return false;
  if (beat === now) return true;
  const a = place.get(beat);
  const b = place.get(now);
  return a !== undefined && b !== undefined && a <= b;
}

export function standing(tree: Tree, sim: Sim, now: string, place: Map<string, number>): Standing {
  const said = new Set(sim.said.map((s) => s.key));
  const have = new Set(sim.have);
  const out: Standing = { open: [], locked: [], marks: new Map() };
  for (const twig of tree.order) {
    const { row, parent } = twig;
    const done = said.has(row.key);
    const next = !parent || said.has(parent);
    const missing = asStrings(row.requires).filter((id) => (isBeat(id) ? !reached(id, now, place) : !have.has(id)));
    if (next && !(done && row.once === true)) {
      if (missing.length) out.locked.push({ twig, missing });
      else out.open.push(twig);
    }
    out.marks.set(row.key, done ? 'said' : !next ? 'later' : missing.length ? 'locked' : 'open');
  }
  return out;
}

/** Have this exchange: remember it and hand over whatever it gives that is new. */
export function say(sim: Sim, twig: Twig): Sim {
  const got = [...new Set(asStrings(twig.row.gives))].filter((id) => !sim.have.includes(id));
  return { ...sim, have: [...sim.have, ...got], said: [...sim.said, { key: twig.row.key, got }] };
}

/**
 * Is the conversation available at all at this story point? A conversation that belongs to a beat and names no beat
 * to end with lasts for that beat only. `momentOf` says whether the story point is a moment of the beat it ends with.
 */
export function availability(dialogue: Record<string, unknown>, now: string, place: Map<string, number>, momentOf: (beat: string) => boolean = () => false): 'early' | 'over' | null {
  const from = asString(dialogue.beat);
  const end = asString(dialogue.until) || from;
  if (!now) return null;
  if (from && place.has(from) && place.has(now) && !reached(from, now, place)) return 'early';
  if (end && end !== now && !momentOf(end) && place.has(end) && place.has(now) && reached(end, now, place)) return 'over';
  return null;
}
