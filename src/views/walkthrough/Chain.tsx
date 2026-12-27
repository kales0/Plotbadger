// What one thing depends on, all the way down (drawn by ChainDiagram): the puzzle needs an item, the item comes from a conversation, the
// conversation needs something else, that is in a place, the place is unlocked by a puzzle. Read from the entries
// themselves, so it shows the chain as it is written down, whether or not the player can follow it yet.

import type { ReactNode } from 'react';
import type { Entity } from '../../../shared/types.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import { EntityChip } from '../../entity/index.ts';
import { useIndex } from '../../lib/store.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import { ChainDiagram, steps } from './ChainDiagram.tsx';

export interface Link {
  id: string;
  /** How it hangs on the one above: "needs", "comes from", "is at". */
  how: string;
  kids: Link[];
}

const MAX_DEPTH = 8;
const MAX_LINKS = 40;

const live = (e: Entity | undefined): e is Entity => !!e && e.status !== 'cut';

/** Entries that hand this one over: a conversation that gives it, a puzzle that unlocks it. */
function givers(id: string, index: BadgerIndex): { id: string; how: string }[] {
  const found: { id: string; how: string }[] = [];
  for (const e of index.in.get(id) ?? []) {
    if (e.via !== 'field' || !live(index.byId.get(e.from))) continue;
    const field = e.field ?? '';
    if (field === 'unlocks') found.push({ id: e.from, how: 'from solving' });
    else if (field.endsWith('gives')) found.push({ id: e.from, how: 'comes from' });
  }
  return found;
}

/** A place this one is inside of, however far up, is unlocked by a puzzle or given by a conversation. */
function lockedAbove(index: BadgerIndex, id: string): boolean {
  const seen = new Set([id]);
  for (let up = asString(index.byId.get(id)?.parent); up && !seen.has(up); up = asString(index.byId.get(up)?.parent)) {
    if (givers(up, index).length) return true;
    seen.add(up);
  }
  return false;
}

function build(index: BadgerIndex, id: string, how: string, depth: number, path: string[], budget: { left: number }, wanted?: string): Link | undefined {
  const e = index.byId.get(id);
  if (!live(e) || budget.left <= 0) return undefined;
  budget.left--;
  const link: Link = { id, how, kids: [] };
  if (depth >= MAX_DEPTH || path.includes(id)) return link;
  const add = (ids: string[], word: string, forThing?: string) => {
    for (const x of ids) {
      const kid = x && !link.kids.some((k) => k.id === x) ? build(index, x, word, depth + 1, [...path, id], budget, forThing) : undefined;
      if (kid) link.kids.push(kid);
    }
  };
  const one = (key: string) => [asString(e[key])].filter(Boolean);
  const handed = () => { for (const g of givers(id, index)) add([g.id], g.how, id); };

  if (e.type === 'puzzles') {
    add(asStrings(e.requiresItems), 'needs');
    add(asStrings(e.requiresPuzzles), 'after solving');
    add(one('location'), 'is at');
  } else if (e.type === 'items') {
    handed();
    add(one('location'), 'is at');
  } else if (e.type === 'clues') {
    handed();
    add(asStrings(e.derivedFrom), 'deduced from');
    add(one('via'), 'carried by');
    add(one('foundAt'), 'is at');
  } else if (e.type === 'secrets') {
    handed();
  } else if (e.type === 'dialogues') {
    // Only what the exchanges that hand over the thing above ask for.
    const rows = asRows<{ gives?: unknown; requires?: unknown }>(e.nodes);
    const asked = rows.filter((r) => !wanted || asStrings(r.gives).includes(wanted)).flatMap((r) => asStrings(r.requires));
    add(asked, 'needs');
    add(one('location'), 'is at');
  } else if (e.type === 'locations') {
    handed();
    // A room with no lock of its own is locked with the place it is inside of, so the chain goes on through that place.
    if (!link.kids.length && lockedAbove(index, id)) add(one('parent'), 'inside');
  }
  return link;
}

/** The whole chain under one entry. Undefined when it depends on nothing that is written down. */
function chainOf(index: BadgerIndex, id: string): Link | undefined {
  const top = build(index, id, '', 0, [], { left: MAX_LINKS });
  return top?.kids.length ? top : undefined;
}

export function State({ id, step, play, index }: { id: string; step: PlayBeat; play: Playthrough; index: BadgerIndex }): ReactNode {
  const e = index.byId.get(id);
  if (e?.type === 'locations') {
    if (step.openLocations.includes(id)) return <span className="chain-state" data-hue="mint"><Icon name="CircleCheck" size="sm" />reachable</span>;
    if (step.lockedPlaces.some((l) => l.id === id)) return <span className="chain-state" data-hue="coral"><Icon name="Lock" size="sm" />locked</span>;
    return <span className="chain-state" data-hue="coral"><Icon name="CircleAlert" size="sm" />not in this beat</span>;
  }
  const got = play.obtained.get(id);
  if (got && got.index <= step.index) return <span className="chain-state" data-hue="mint"><Icon name="CircleCheck" size="sm" />{e?.type === 'puzzles' ? 'can be solved' : e?.type === 'dialogues' ? 'can be had' : 'in reach'}</span>;
  if (got) return <span className="chain-state" data-hue="slate"><Icon name="Clock" size="sm" />not until <EntityChip id={got.beat} outline /></span>;
  return <span className="chain-state" data-hue="coral"><Icon name="CircleAlert" size="sm" />out of reach</span>;
}

/** Whether `Chain` draws anything for this entry at this beat, for a page that gives the drawing room. */
export function hasChain(index: BadgerIndex, id: string, step: PlayBeat): boolean {
  const top = chainOf(index, id);
  return !!top && steps(top, step, index).kids.length > 0;
}

/** Everything `id` depends on, drawn as a chain, with whether each link is within the player's reach at this beat. */
export function Chain({ id, step, play }: { id: string; step: PlayBeat; play: Playthrough }) {
  const index = useIndex();
  const top = chainOf(index, id);
  if (!top) return null;
  return <div className="en-under"><ChainDiagram top={top} step={step} play={play} index={index} /></div>;
}
