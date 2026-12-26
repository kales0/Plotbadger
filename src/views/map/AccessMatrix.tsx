// Which places each beat has. Clicking a cell sets the beat at the place, or takes the place off the beat.

import { memo, useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import { EntityActions, ReviewDot, useFlash } from '../../entity/index.ts';
import { useFocusTarget, useStoryFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { openEntity } from '../../lib/router.ts';
import { useEntity, useIndex } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Icon, tipProps } from '../../ui/index.ts';
import { nameOf } from '../walkthrough/data.ts';
import { addPlace, dropPlace } from '../walkthrough/fixes.ts';
import { placeState } from './places.ts';
import type { PlaceState } from './places.ts';

interface Cell {
  state: PlaceState;
  /** The beat takes place here, locked or not. */
  here: boolean;
  tip: string;
  /** Missing where a click changes nothing: the tip says what to change instead. */
  run?: () => void;
}

function cellFor(id: string, name: string, holds: boolean, s: PlayBeat, tracked: boolean, index: BadgerIndex): Cell {
  const { beat } = s;
  const at = asString(beat.name) || beat.id;
  const state = placeState(id, s, tracked);
  const here = tracked && s.places.includes(id);
  const lock = state === 'locked' ? s.lockedPlaces.find((l) => l.id === id) : undefined;
  const locked = !lock ? '' : lock.by ? ` It is locked until ${nameOf(index, lock.by)} is done.` : ' It is locked, and nothing unlocks it in this beat.';
  if (here && s.placesFrom) {
    return { state, here, tip: `${at} has no places of its own, so it uses those of ${nameOf(index, s.placesFrom)}, and ${name} is one of them.${locked}` };
  }
  if (here) return { state, here, tip: `${at} takes place at ${name}.${locked} Click to take ${name} off this beat.`, run: () => dropPlace(beat.id, id) };
  if (state !== 'no') {
    let holder = asString(index.byId.get(id)?.parent);
    for (const seen = new Set<string>(); holder && !s.places.includes(holder) && !seen.has(holder); holder = asString(index.byId.get(holder)?.parent)) seen.add(holder);
    const around = holder ? nameOf(index, holder) : 'a place of this beat';
    return { state, here, tip: `${name} is inside ${around}, where ${at} takes place.${locked} To take it out of this beat, take ${around} off the beat.` };
  }
  const keeps = s.placesFrom ? ` It then has places of its own: those of ${nameOf(index, s.placesFrom)} and this one.` : '';
  const first = tracked ? '' : ' Once a beat has a place, the player can only go to the places of each beat.';
  return { state, here, tip: `Click to set ${at} at ${holds ? `${name} and everything inside it` : name}.${keeps}${first}`, run: () => addPlace(s, id) };
}

const Row = memo(function Row({ id, depth, holds, dim, row, steps, play, index, focus, selected, onSelect }: {
  id: string; depth: number; holds: boolean; dim: boolean; row: number; steps: PlayBeat[]; play: Playthrough; index: BadgerIndex; focus: StoryFocus; selected: boolean; onSelect: (id: string) => void;
}) {
  const entity = useEntity(id);
  const flash = useFlash(id);
  if (!entity) return null;
  const name = asString(entity.name) || id;
  return (
    <tr className={cx(selected && 'is-selected', dim && 'is-dim')}>
      <th scope="row" className="acc-place">
        <div className={cx('acc-name', flash && 'flash')} style={{ paddingLeft: `${depth * 1.25}rem` }}>
          {depth > 0 && <Icon name="CornerDownRight" size="sm" className="faint" />}
          <button type="button" className="truncate grow" title={name} onClick={() => onSelect(id)}>{name}</button>
          <EntityActions id={id} className="ent-quiet is-over" />
          <ReviewDot id={id} small />
        </div>
      </th>
      {steps.map((s, i) => {
        const c = cellFor(id, name, holds, s, play.tracked, index);
        const words = [c.here ? 'takes place here' : c.state === 'no' ? 'not one of its places' : 'inside one of its places', ...(c.state === 'locked' ? ['locked'] : [])].join(', ');
        return (
          <td key={s.beat.id} className={cx(i > 0 && steps[i - 1].act !== s.act && 'is-act')}>
            <button type="button" className={cx('acc-cell', `is-${c.state}`, c.here && 'is-set', !c.run && 'is-fixed', focus.level(s.beat.id) === 'out' && 'is-unfocused')} data-cell={`${row}:${i}`} tabIndex={row === 0 && i === 0 ? 0 : -1}
              aria-label={`${name}, ${asString(s.beat.name)}: ${words}. ${c.tip}`} aria-disabled={!c.run} onClick={c.run} {...tipProps(c.tip)}>
              {c.here ? <span className="acc-word">here</span> : c.state !== 'no' && <span>inside</span>}
              {c.state === 'locked' && <span className="acc-lock"><Icon name="Lock" size="sm" />locked</span>}
            </button>
          </td>
        );
      })}
    </tr>
  );
});

function BeatHead({ step, faded }: { step: PlayBeat; faded: boolean }) {
  const flash = useFlash(step.beat.id);
  const name = asString(step.beat.name) || step.beat.id;
  return <button type="button" className={cx('acc-beat', step.beat.weight === 'core' && 'is-core', faded && 'is-unfocused', flash && 'flash')} onClick={() => openEntity(step.beat.id)} title={name}><span className="clamp-3">{name}</span></button>;
}

export function AccessMatrix({ rows, holds, dim, play, acts, selected, onSelect }: {
  rows: { id: string; depth: number }[]; holds: (id: string) => boolean; dim: Set<string>; play: Playthrough; acts: string[]; selected: string | undefined; onSelect: (id: string) => void;
}) {
  const index = useIndex();
  const steps = useMemo(() => (acts.length ? play.beats.filter((s) => acts.includes(s.act ?? '')) : play.beats), [play, acts]);
  const focus = useStoryFocus();
  const target = useFocusTarget();
  const box = useRef<HTMLDivElement>(null);
  const picked = focus.active && target ? `${target.kind}:${target.id}` : '';
  // The first beat in focus goes next to the column that stays in place.
  useEffect(() => {
    const el = box.current;
    const first = picked ? steps.find((s) => focus.beats.has(s.beat.id)) : undefined;
    if (!el || !first) return;
    const column = el.querySelector(`[data-column="${CSS.escape(first.beat.id)}"]`);
    const fixed = el.querySelector('thead .acc-place');
    if (column && fixed) el.scrollLeft += column.getBoundingClientRect().left - fixed.getBoundingClientRect().right;
  }, [picked]);   // eslint-disable-line react-hooks/exhaustive-deps
  const groups: { act: string | undefined; n: number }[] = [];
  for (const s of steps) {
    const tail = groups[groups.length - 1];
    if (tail && tail.act === s.act) tail.n++;
    else groups.push({ act: s.act, n: 1 });
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTableElement>) => {
    const at = (e.target as HTMLElement).dataset?.cell;
    const step = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key];
    if (!at || !step) return;
    e.preventDefault();
    const [r, c] = at.split(':').map(Number);
    e.currentTarget.querySelector<HTMLElement>(`[data-cell="${r + step[0]}:${c + step[1]}"]`)?.focus();
  };
  return (
    <div className="acc" ref={box}>
      <table className="acc-table" onKeyDown={onKeyDown}>
        <thead>
          <tr className="acc-acts">
            <th className="acc-place" rowSpan={2} scope="col">Place</th>
            {groups.map((g, i) => <th key={`${g.act ?? ''}${i}`} colSpan={g.n} scope="colgroup" className={cx(i > 0 && 'is-act')}><span className={cx('acc-act', !!g.act && focus.level(g.act) === 'out' && 'is-unfocused')}>{g.act ? nameOf(index, g.act) : 'No act'}</span></th>)}
          </tr>
          <tr className="acc-beats">{steps.map((s, i) => <th key={s.beat.id} scope="col" data-column={s.beat.id} className={cx(i > 0 && steps[i - 1].act !== s.act && 'is-act')}><BeatHead step={s} faded={focus.level(s.beat.id) === 'out'} /></th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => <Row key={r.id} id={r.id} depth={r.depth} holds={holds(r.id)} dim={dim.has(r.id)} row={i} steps={steps} play={play} index={index} focus={focus} selected={r.id === selected} onSelect={onSelect} />)}
        </tbody>
      </table>
    </div>
  );
}
