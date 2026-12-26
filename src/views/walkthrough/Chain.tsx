// What one thing depends on, all the way down, as a row of pictures: the puzzle needs an item, the item comes from a conversation, the
// conversation needs something else, that is in a place, the place is opened by a puzzle. Read from the entries
// themselves, so it shows the chain as it is written down, whether or not the player can follow it yet.

import type { ReactNode } from 'react';
import type { Entity } from '../../../shared/types.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { EntityArt, EntityChip, EntityLink } from '../../entity/index.ts';
import { useIndex } from '../../lib/store.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';

interface Link {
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
    // A room with no way in of its own is reached through the place it is inside of.
    if (!link.kids.length && e.openFromStart !== true && !(index.in.get(id) ?? []).some((x) => x.field === 'opens')) add(one('parent'), 'inside');
  }
  return link;
}

/** The whole chain under one entry. Undefined when it depends on nothing that is written down. */
function chainOf(index: BadgerIndex, id: string): Link | undefined {
  const top = build(index, id, '', 0, [], { left: MAX_LINKS });
  return top?.kids.length ? top : undefined;
}

function State({ id, step, play, index }: { id: string; step: PlayBeat; play: Playthrough; index: BadgerIndex }): ReactNode {
  const e = index.byId.get(id);
  if (e?.type === 'locations') {
    if (step.openLocations.includes(id)) return <span className="chain-state" data-hue="mint"><Icon name="CircleCheck" size="sm" />open</span>;
    const opener = (index.in.get(id) ?? []).find((x) => x.field === 'opens');
    return opener ? <span className="chain-state" data-hue="slate"><Icon name="Clock" size="sm" />opens at <EntityChip id={opener.from} outline /></span>
      : <span className="chain-state" data-hue="coral"><Icon name="Lock" size="sm" />not open</span>;
  }
  const got = play.obtained.get(id);
  if (got && got.index <= step.index) return <span className="chain-state" data-hue="mint"><Icon name="CircleCheck" size="sm" />{e?.type === 'puzzles' ? 'can be solved' : e?.type === 'dialogues' ? 'can be had' : 'in reach'}</span>;
  if (got) return <span className="chain-state" data-hue="slate"><Icon name="Clock" size="sm" />not until <EntityChip id={got.beat} outline /></span>;
  return <span className="chain-state" data-hue="coral"><Icon name="CircleAlert" size="sm" />out of reach</span>;
}

/** One link as a picture with its name under it, and what it depends on to its right. */
function Links({ links, step, play, index, first }: { links: Link[]; step: PlayBeat; play: Playthrough; index: BadgerIndex; first?: boolean }) {
  // A place that is simply open is not a step on the way: only a place that has to be opened is.
  const steps = links.filter((l) => l.kids.length > 0 || index.byId.get(l.id)?.type !== 'locations' || !step.openLocations.includes(l.id));
  if (!steps.length) return null;
  return (
    <ul className={first ? 'chain' : 'chain is-kids'}>
      {steps.map((l) => (
        <li key={l.id} className="chain-step">
          <div className="chain-card" data-hue={COLLECTION_BY_KEY[index.byId.get(l.id)?.type ?? 'items']?.hue ?? 'slate'}>
            <span className="meta chain-how">{l.how}</span>
            <EntityArt id={l.id} shape={index.byId.get(l.id)?.type === 'characters' ? 'tall' : 'square'} />
            <span className="chain-name clamp-2"><EntityLink id={l.id} /></span>
            <State id={l.id} step={step} play={play} index={index} />
          </div>
          {l.kids.length > 0 && <Links links={l.kids} step={step} play={play} index={index} />}
        </li>
      ))}
    </ul>
  );
}

/** Everything `id` depends on, as a chain of pictures read from left to right, with whether each is within the player's reach at this beat. */
export function Chain({ id, step, play }: { id: string; step: PlayBeat; play: Playthrough }) {
  const index = useIndex();
  const top = chainOf(index, id);
  if (!top) return null;
  return <div className="en-under chain-box"><p className="label chain-title">How the player gets there</p><Links links={top.kids} step={step} play={play} index={index} first /></div>;
}
