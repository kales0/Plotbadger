// Which places are open at which beat. Clicking a cell opens or closes the place from that beat on.

import { memo, useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import { EntityActions, ReviewDot, useFlash } from '../../entity/index.ts';
import { useFocusTarget, useStoryFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { openEntity } from '../../lib/router.ts';
import { useEntity, useIndex } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Icon, tipProps, Toggle } from '../../ui/index.ts';
import { listWith, nameOf, patch } from '../walkthrough/data.ts';
import { openPlace } from '../walkthrough/fixes.ts';

interface Cell { state: 'opens' | 'closes' | 'open' | 'closed' | 'not set'; scene: boolean; tip: string; run: () => void }

function cellFor(id: string, name: string, holds: boolean, s: PlayBeat, tracked: boolean): Cell {
  const { beat } = s;
  const at = asString(beat.name) || beat.id;
  const what = holds ? `${name} and everything inside it` : name;
  const open = tracked && s.openLocations.includes(id);
  const state = !tracked ? 'not set' : s.newlyOpen.includes(id) ? 'opens' : s.newlyClosed.includes(id) ? 'closes' : open ? 'open' : 'closed';
  const scene = asStrings(beat.locations).includes(id);
  if (asStrings(beat.opens).includes(id)) {
    return { state, scene, tip: `Click so that ${at} no longer opens ${name}`, run: () => patch(beat.id, { opens: listWith(beat.id, 'opens', [], [id]) }) };
  }
  if (asStrings(beat.closes).includes(id)) {
    return { state, scene, tip: `Click so that ${at} no longer closes ${name}`, run: () => patch(beat.id, { closes: listWith(beat.id, 'closes', [], [id]) }) };
  }
  if (open) return { state, scene, tip: `Click to close ${what} from ${at} on`, run: () => patch(beat.id, { closes: listWith(beat.id, 'closes', [id]) }) };
  return { state, scene, tip: `Click to open ${what} from ${at} on${tracked ? '' : '. Every other place then starts out closed'}`, run: () => openPlace(beat.id, id) };
}

const Row = memo(function Row({ id, depth, holds, dim, row, steps, play, focus, selected, onSelect }: {
  id: string; depth: number; holds: boolean; dim: boolean; row: number; steps: PlayBeat[]; play: Playthrough; focus: StoryFocus; selected: boolean; onSelect: (id: string) => void;
}) {
  const entity = useEntity(id);
  const flash = useFlash(id);
  if (!entity) return null;
  const name = asString(entity.name) || id;
  const start = entity.openFromStart === true;
  const startTip = start ? `Click so that ${name} is no longer open from the start` : `Click to open ${name} from the start${play.tracked ? '' : '. Every other place then starts out closed'}`;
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
      <td className="acc-start"><span {...tipProps(startTip)}><Toggle checked={start} label={start ? 'open' : <span className="sr-only">Open from the start</span>} onChange={(on) => patch(id, { openFromStart: on || null })} /></span></td>
      {steps.map((s, i) => {
        const c = cellFor(id, name, holds, s, play.tracked);
        return (
          <td key={s.beat.id} className={cx(i > 0 && steps[i - 1].act !== s.act && 'is-act')}>
            <button type="button" className={cx('acc-cell', `is-${c.state.replace(' ', '-')}`, focus.level(s.beat.id) === 'out' && 'is-unfocused')} data-cell={`${row}:${i}`} tabIndex={row === 0 && i === 0 ? 0 : -1}
              aria-label={`${name}, ${asString(s.beat.name)}: ${c.state}${c.scene ? ', set here' : ''}. ${c.tip}`} onClick={c.run} {...tipProps(c.tip)}>
              {c.state !== 'closed' && <span className="acc-word">{c.state}</span>}
              {c.scene && <span className="acc-scene">set here</span>}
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
  // The first beat in focus goes next to the columns that stay in place.
  useEffect(() => {
    const el = box.current;
    const first = picked ? steps.find((s) => focus.beats.has(s.beat.id)) : undefined;
    if (!el || !first) return;
    const column = el.querySelector(`[data-column="${CSS.escape(first.beat.id)}"]`);
    const fixed = el.querySelector('thead .acc-start');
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
            <th className="acc-start" rowSpan={2} scope="col">From the start</th>
            {groups.map((g, i) => <th key={`${g.act ?? ''}${i}`} colSpan={g.n} scope="colgroup" className={cx(i > 0 && 'is-act')}><span className={cx('acc-act', !!g.act && focus.level(g.act) === 'out' && 'is-unfocused')}>{g.act ? nameOf(index, g.act) : 'No act'}</span></th>)}
          </tr>
          <tr className="acc-beats">{steps.map((s, i) => <th key={s.beat.id} scope="col" data-column={s.beat.id} className={cx(i > 0 && steps[i - 1].act !== s.act && 'is-act')}><BeatHead step={s} faded={focus.level(s.beat.id) === 'out'} /></th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => <Row key={r.id} id={r.id} depth={r.depth} holds={holds(r.id)} dim={dim.has(r.id)} row={i} steps={steps} play={play} focus={focus} selected={r.id === selected} onSelect={onSelect} />)}
        </tbody>
      </table>
    </div>
  );
}
