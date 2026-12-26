// One-click ways to clear a blocker: open the place, obtain the item, start the conversation… in this beat.

import type { BadgerIndex } from '../../../shared/graph.ts';
import type { Beat } from '../../../shared/types.ts';
import type { PlayBeat } from '../../../shared/playthrough.ts';
import { isVisible } from '../../lib/store.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
import { listWith, liveEntity, nameOf, patch } from './data.ts';

export interface Fix { label: string; icon: string; run: () => void }

/** Open a place from this beat on (and stop the same beat from closing it). */
export function openPlace(beatId: string, place: string): void {
  const closes = asStrings(liveEntity(beatId)?.closes).includes(place);
  patch(beatId, { opens: listWith(beatId, 'opens', [place]), ...(closes ? { closes: listWith(beatId, 'closes', [], [place]) } : {}) });
}

export function fixesFor(id: string, step: PlayBeat, index: BadgerIndex, tracked: boolean, depth = 0): Fix[] {
  const e = index.byId.get(id);
  if (!e || e.status === 'cut' || !isVisible(e) || depth > 3) return [];
  const beat: Beat = step.beat;
  const name = nameOf(index, id);
  const shut = (place: unknown): Fix[] => {
    const p = index.byId.get(asString(place));
    if (!tracked || !p || p.type !== 'locations' || p.status === 'cut' || !isVisible(p) || step.openLocations.includes(p.id)) return [];
    return [{ label: `Open ${nameOf(index, p.id)} here`, icon: 'MapPin', run: () => openPlace(beat.id, p.id) }];
  };
  const missing = (ids: string[]): Fix[] => {
    const known = new Set([...step.puzzlesWaiting, ...step.dialogues.flatMap((d) => d.exchanges)].flatMap((x) => x.needs.map((n) => n.id)));
    const next = ids.find((x) => known.has(x)) ?? ids[0];
    return next && next !== id ? fixesFor(next, step, index, tracked, depth + 1) : [];
  };
  switch (e.type) {
    case 'items':
      return [...shut(e.location), { label: `Obtain ${name} in this beat`, icon: 'Package', run: () => patch(id, { obtainedIn: beat.id }) }];
    case 'clues':
      if (index.byId.get(asString(e.foundAt))?.type === 'locations') return shut(e.foundAt);
      return [{ label: `Make ${name} available from this beat`, icon: 'Search', run: () => patch(id, { beat: beat.id }) }, ...(asString(e.via) ? missing([asString(e.via)]) : [])];
    case 'secrets':
      return [{ label: `Reveal ${name} in this beat`, icon: 'KeyRound', run: () => patch(beat.id, { reveals: listWith(beat.id, 'reveals', [id]) }) }];
    case 'puzzles': {
      const waiting = step.puzzlesWaiting.find((p) => p.id === id);
      const place = shut(e.location);
      if (place.length) return place;
      if (waiting?.needs.length) return missing(waiting.needs.map((n) => n.id));
      return waiting ? [] : [{ label: `Move ${name} to this beat`, icon: 'Puzzle', run: () => patch(id, { beat: beat.id }) }];
    }
    case 'dialogues': {
      if (!asRows(e.nodes).length) return [];
      const now = step.dialogues.find((d) => d.id === id);
      if (now) return missing(now.exchanges.flatMap((x) => x.needs.map((n) => n.id)));
      const place = shut(e.location);
      if (place.length) return place;
      return [{ label: `Start ${name} in this beat`, icon: 'MessagesSquare', run: () => patch(id, { beat: beat.id, ...(asString(e.until) ? { until: null } : {}) }) }];
    }
    default: return [];
  }
}
