// The beats of one act as cards joined by lines, in the look of the app's other diagrams (see ChainDiagram.tsx).
// The cards fill the width and wrap onto further rows; the line curves round from the end of one row to the start
// of the next. The browser lays the cards out, so the lines are drawn from where the cards are measured to be.

import { Fragment, useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Hue } from '../../../shared/types.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { cx, remPx } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import { LINE_KINDS, LINE_LOOK, linesOf } from '../flow/model.ts';
import { addKey, AddLine, InsertPoint } from './AddLine.tsx';
import type { Adding } from './AddLine.tsx';
import { BeatCard } from './BeatCard.tsx';
import { BeatRow } from './BeatRow.tsx';
import type { OutlineActions } from './BeatRow.tsx';
import { spotKey } from './model.ts';
import type { BeatNode, Spot } from './model.ts';
import type { Marks } from './staging.ts';

/** What the cards and the lists inside them need to know. Cards and rows only receive the primitives they use. */
export interface Look {
  /** Beats whose moments are folded away. */
  folded: Set<string>;
  matches: Set<string> | null;
  focus: StoryFocus;
  /** The act or beat in focus alone, without the Changes switch. */
  story: StoryFocus;
  detailed: boolean;
  dots: boolean;
  movable: boolean;
  spotted: string | null;
  dragging: string | null;
  marks: Marks;
  adding: Adding;
  actions: OutlineActions;
}

/** The moments of a beat, listed inside its card. */
export function BeatList({ nodes, act, parent, look }: { nodes: BeatNode[]; act: string | null; parent: string; look: Look }) {
  const last = nodes[nodes.length - 1];
  const tail: Spot | null = last ? { act, parent, after: last.beat.id } : null;
  return (
    <ol className="ol-list is-nested">
      {nodes.map((n, i) => {
        const { id } = n.beat;
        const folded = look.folded.has(id);
        const inside: Spot = { act, parent: id };
        const starting = addKey(look.adding.at) === spotKey(inside);
        const showMoments = n.children.length > 0 && !folded;
        const before: Spot = i === 0 ? { act, parent, before: id } : { act, parent, after: nodes[i - 1].beat.id };
        return (
          <li key={id} data-item={id} className={cx('ol-item', look.dragging === id && 'is-dragging')}>
            <InsertPoint spot={before} adding={look.adding} enabled={look.movable} />
            <BeatRow
              id={id} act={act ?? ''} parent={parent} first={showMoments ? n.children[0].beat.id : ''} moments={n.children.length} folded={folded}
              detailed={look.detailed} dim={!!look.matches && !look.matches.has(id)} faded={look.focus.level(id) === 'out'} apart={look.story.level(id) === 'out'} spotted={look.spotted === id} movable={look.movable}
              canUp={i > 0} canDown={i < nodes.length - 1} canIn={i > 0} dots={look.dots} moved={look.marks.beats.has(id)} attached={look.marks.attached.get(id)?.join(' ') ?? ''} actions={look.actions}
            />
            {showMoments && <BeatList nodes={n.children} act={act} parent={id} look={look} />}
            {starting && <div className="ol-list is-nested"><AddLine key={spotKey(inside)} adding={look.adding} /></div>}
          </li>
        );
      })}
      {tail && <li><InsertPoint spot={tail} adding={look.adding} enabled={look.movable} /></li>}
    </ol>
  );
}

// ───────────────────────── the lines ─────────────────────────

/** How far beyond the end of a row the line runs before it turns, and the radius of its corners. In rem. */
const OUT = 0.875;
const TURN = 0.625;
/** Size of the arrowhead, in rem. */
const TIP = 0.6;

/** One line as it is drawn, in px from the top left of the flow. `x` and `y` are where its word goes. */
interface Seg { from: string; to: string; d: string; x: number; y: number }
interface Drawn { rem: number; segs: Seg[]; sig: string }
const NOTHING_DRAWN: Drawn = { rem: 16, segs: [], sig: '' };

/** What ties two beats that stand next to each other, when it is more than their order. */
interface Tie { word: string; line: 'solid' | 'dashed' | 'dotted' | 'strong'; hue?: Hue }

const tenth = (n: number): number => Math.round(n * 10) / 10;

function drawLines(el: HTMLElement): Omit<Drawn, 'sig'> {
  const origin = el.getBoundingClientRect();
  const rem = remPx();
  const cards = [...el.querySelectorAll<HTMLElement>(':scope > [data-node]')].map((card) => {
    const r = card.getBoundingClientRect();
    return { key: card.dataset.node ?? '', left: tenth(r.left - origin.left), right: tenth(r.right - origin.left), top: tenth(r.top - origin.top), bottom: tenth(r.bottom - origin.top) };
  });
  const out = OUT * rem;
  const turn = TURN * rem;
  const segs: Seg[] = [];
  for (let i = 0; i + 1 < cards.length; i++) {
    const a = cards[i];
    const b = cards[i + 1];
    const ay = tenth((a.top + a.bottom) / 2);
    const by = tenth((b.top + b.bottom) / 2);
    if (Math.abs(a.top - b.top) < 1 && b.left >= a.right) {
      const bend = tenth((b.left - a.right) / 2);
      segs.push({ from: a.key, to: b.key, d: `M${a.right} ${ay}C${a.right + bend} ${ay} ${b.left - bend} ${by} ${b.left} ${by}`, x: a.right + bend, y: tenth((ay + by) / 2) });
      continue;
    }
    // Round the end of the row, back along under it, and down into the top of the first card of the next row.
    // It lands a little way in from the card's corner, so it needs no room to the left of the cards.
    const right = tenth(a.right + out);
    const into = tenth(b.left + Math.min(3 * rem, (b.right - b.left) / 4));
    const low = Math.max(...cards.filter((c) => Math.abs(c.top - a.top) < 1).map((c) => c.bottom));
    const under = tenth((low + b.top) / 2);
    const drop = tenth(Math.min(turn, (b.top - under) * 0.6));
    const d = `M${a.right} ${ay}L${right - turn} ${ay}Q${right} ${ay} ${right} ${ay + turn}L${right} ${under - turn}Q${right} ${under} ${right - turn} ${under}`
      + `L${into + drop} ${under}Q${into} ${under} ${into} ${under + drop}L${into} ${b.top}`;
    segs.push({ from: a.key, to: b.key, d, x: tenth((into + right) / 2), y: under });
  }
  return { rem, segs };
}

// ───────────────────────── the flow ─────────────────────────

export function BeatFlow({ nodes, act, look, firstSection, lastSection, addable }: {
  nodes: BeatNode[];
  act: string | null;
  look: Look;
  firstSection: boolean;
  lastSection: boolean;
  /** The act ends with a card that adds a beat. Off while filters hide part of the story. */
  addable: boolean;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<Drawn>(NOTHING_DRAWN);
  const watcher = useRef<ResizeObserver | null>(null);
  const watched = useRef(new Set<Element>());

  const measure = useCallback(() => {
    const el = box.current;
    if (!el || !el.clientWidth) return;
    const next = drawLines(el);
    const sig = JSON.stringify(next);
    setDrawn((cur) => (cur.sig === sig ? cur : { ...next, sig }));
  }, []);

  useLayoutEffect(() => {
    const ro = new ResizeObserver(measure);
    watcher.current = ro;
    return () => { ro.disconnect(); watcher.current = null; watched.current = new Set(); };
  }, [measure]);

  // After every time the flow is drawn: other cards may be on show, in another order, and so the lines may have moved.
  // A card that only changes size (a picture arrives, a summary is edited, moments unfold) is caught by the observer.
  useLayoutEffect(() => {
    const el = box.current;
    const ro = watcher.current;
    if (!el || !ro) return;
    const now = new Set<Element>([el, ...el.querySelectorAll(':scope > [data-node]')]);
    for (const x of watched.current) if (!now.has(x)) ro.unobserve(x);
    for (const x of now) if (!watched.current.has(x)) ro.observe(x);
    watched.current = now;
    measure();
  });

  const ties = useMemo(() => {
    const found = new Map<string, Tie>();
    nodes.forEach((n, i) => {
      const next = nodes[i + 1]?.beat.id;
      if (!next) return;
      const lines = linesOf(n.beat).filter((l) => l.to === next);
      const line = lines.find((l) => l.kind !== 'then') ?? lines[0];
      if (!line) return;
      // Plain order needs no word, unless she wrote one on the line herself.
      const word = line.kind === 'then' ? line.label : line.label || (LINE_KINDS.find((k) => k.value === line.kind)?.label ?? line.kind);
      found.set(`${n.beat.id}>${next}`, { word, ...LINE_LOOK[line.kind] });
    });
    return found;
  }, [nodes]);

  if (!nodes.length && !addable) return null;

  const at = addKey(look.adding.at);
  const end: Spot = { act, parent: null };
  const last = nodes[nodes.length - 1];
  const ending = at === spotKey(end) || (!!last && at === spotKey({ act, parent: null, after: last.beat.id }));
  const tip = `ol-tip-${uid}`;
  /** Not in the story focus. The field for a new beat is never out of it. */
  const out = (key: string): boolean => !key.startsWith('+') && look.focus.level(key) === 'out';

  return (
    <div ref={box} className="ol-flow" role="list">
      <svg className="ol-flow-lines" aria-hidden>
        <defs>
          <marker id={tip} viewBox="0 0 10 10" refX="9.5" refY="5" markerUnits="userSpaceOnUse" markerWidth={TIP * drawn.rem} markerHeight={TIP * drawn.rem} orient="auto"><path d="M0 1 10 5 0 9Z" /></marker>
        </defs>
        {drawn.segs.map((s) => {
          const tie = ties.get(`${s.from}>${s.to}`);
          return <path key={`${s.from}>${s.to}`} d={s.d} className={cx('ol-flow-line', tie && tie.line !== 'solid' && `is-${tie.line}`, (out(s.from) || out(s.to)) && 'is-faint')} data-hue={tie?.hue} markerEnd={`url(#${tip})`} />;
        })}
      </svg>
      {drawn.segs.map((s) => {
        const tie = ties.get(`${s.from}>${s.to}`);
        return tie?.word ? <span key={`${s.from}>${s.to}`} className={cx('ol-flow-word', (out(s.from) || out(s.to)) && 'is-faint')} data-hue={tie.hue} style={{ left: s.x, top: s.y }}>{tie.word}</span> : null;
      })}
      {nodes.map((n, i) => {
        const { id } = n.beat;
        const folded = look.folded.has(id);
        const inside: Spot = { act, parent: id };
        const starting = at === spotKey(inside);
        const showMoments = n.children.length > 0 && !folded;
        const before: Spot = i === 0 ? { act, parent: null, before: id } : { act, parent: null, after: nodes[i - 1].beat.id };
        return (
          <Fragment key={id}>
            {/* A new beat between two others is named where it will stand, and the line runs through it. */}
            {at === spotKey(before) && <div className="ol-card is-adding" role="listitem" data-node={`+${id}`}><AddLine key={at} adding={look.adding} /></div>}
            <BeatCard
              id={id} act={act ?? ''} first={showMoments ? n.children[0].beat.id : ''} next={nodes[i + 1]?.beat.id ?? ''} moments={n.children.length} folded={folded}
              detailed={look.detailed} dim={!!look.matches && !look.matches.has(id)} faded={out(id)} apart={look.story.level(id) === 'out'} spotted={look.spotted === id} movable={look.movable} dragging={look.dragging === id}
              canUp={i > 0 || !firstSection} canDown={i < nodes.length - 1 || !lastSection} canIn={i > 0} dots={look.dots} moved={look.marks.beats.has(id)} attached={look.marks.attached.get(id)?.join(' ') ?? ''} actions={look.actions}
            >
              {(showMoments || starting) && (
                <>
                  {showMoments && <BeatList nodes={n.children} act={act} parent={id} look={look} />}
                  {starting && <AddLine key={spotKey(inside)} adding={look.adding} />}
                </>
              )}
            </BeatCard>
          </Fragment>
        );
      })}
      {addable && (ending
        ? <div className="ol-card is-adding" role="listitem" data-card="1" data-drop="end" data-act={act ?? ''}><AddLine key={at} adding={look.adding} /></div>
        : <button type="button" className="ol-card is-add" data-card="1" data-drop="end" data-act={act ?? ''} onClick={() => look.adding.start(end)}><Icon name="Plus" size="sm" />Add beat</button>)}
    </div>
  );
}
