// The chain behind a requirement as a diagram in the look of the app's other diagrams: cards joined by curved
// lines with a word on each line. It lays itself out in the width it is given and wraps onto further rows, the
// line curving round from the end of one row to the start of the next. Sizes are rem.

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import { EntityArt, EntityLink } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { useScale } from '../../lib/scale.ts';
import { cx, remPx } from '../../lib/util.ts';
import { SegmentedControl } from '../../ui/index.ts';
import { State } from './Chain.tsx';
import type { Link } from './Chain.tsx';
import './ChainDiagram.css';

/** The least a card is wide. With room to spare in a row the cards share it, up to the most. */
const NODE_W = 15;
const NODE_W_MOST = 24;
/** Room for a name on two lines and, under it, whether it is within reach on two. */
const NODE_H = 5.75;
/** Between two cards on a row: room for the word on the line. */
const GAP_X = 6.5;
const ROW_H = NODE_H + 0.875;
/** Between two rows of the diagram: the line from one to the next runs through it. */
const BAND_GAP = 2.75;
const PAD = 1.25;
const TURN = 0.625;

/** The same tie read from the other end, for reading the chain in the order the player does it. */
const FORWARD: Record<string, string> = {
  needs: 'needed for', 'comes from': 'gives', 'is at': 'holds', 'from solving': 'unlocks', 'after solving': 'then',
  'deduced from': 'leads to', 'carried by': 'carries', inside: 'leads into',
};

type Order = 'forward' | 'goal';

interface Placed { link: Link; parent?: Placed; depth: number; slot: number; col: number; band: number; x: number; y: number }

function place(top: Link, order: Order, width: number): { nodes: Placed[]; height: number; nodeW: number } {
  const nodes: Placed[] = [];
  let leaves = 0;
  const walk = (link: Link, depth: number, parent?: Placed): Placed => {
    const node: Placed = { link, parent, depth, slot: 0, col: 0, band: 0, x: 0, y: 0 };
    nodes.push(node);
    const kids = link.kids.map((k) => walk(k, depth + 1, node));
    // A card sits level with the middle of what it depends on.
    node.slot = kids.length ? kids.reduce((n, k) => n + k.slot, 0) / kids.length : leaves++;
    return node;
  };
  walk(top, 0);
  const deepest = Math.max(...nodes.map((n) => n.depth));
  const perRow = Math.max(1, Math.floor((width - 2 * PAD + GAP_X) / (NODE_W + GAP_X)));
  // A short chain does not leave the rest of the row empty while its names are cut short.
  const across = Math.min(perRow, deepest + 1);
  const nodeW = Math.max(NODE_W, Math.min(NODE_W_MOST, Math.floor(((width - 2 * PAD - (across - 1) * GAP_X) / across) * 10) / 10));
  for (const n of nodes) {
    n.col = order === 'goal' ? n.depth : deepest - n.depth;
    n.band = Math.floor(n.col / perRow);
    n.x = PAD + (n.col % perRow) * (nodeW + GAP_X);
  }
  // Each row of the diagram is only as tall as what is in it.
  let top0 = 0;
  for (let band = 0; band <= Math.floor(deepest / perRow); band++) {
    const here = nodes.filter((n) => n.band === band);
    if (!here.length) continue;
    const low = Math.min(...here.map((n) => n.slot));
    const high = Math.max(...here.map((n) => n.slot));
    for (const n of here) n.y = top0 + (n.slot - low) * ROW_H;
    top0 += (high - low) * ROW_H + NODE_H + BAND_GAP;
  }
  return { nodes, height: Math.max(NODE_H, top0 - BAND_GAP), nodeW };
}

/**
 * Leaves out a place that is simply reachable: it is not a step on the way. Only a place that has to be unlocked, or
 * that the player cannot go to, is. A place that several things are at is shown once, at the first of them.
 */
export function steps(link: Link, step: PlayBeat, index: BadgerIndex, shown = new Set<string>()): Link {
  const kids: Link[] = [];
  for (const kid of link.kids) {
    const place = index.byId.get(kid.id)?.type === 'locations';
    if (place && shown.has(kid.id)) continue;
    const k = steps(kid, step, index, shown);
    if (place && !k.kids.length && step.openLocations.includes(k.id)) continue;
    if (place) shown.add(k.id);
    kids.push(k);
  }
  return { ...link, kids };
}

export function ChainDiagram({ top, step, play, index }: { top: Link; step: PlayBeat; play: Playthrough; index: BadgerIndex }) {
  useScale();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(60);
  const [saved, setOrder] = usePref<Order>('play.chainOrder', 'forward');
  const order: Order = saved === 'goal' ? 'goal' : 'forward';

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => { if (el.clientWidth) setWidth(Math.round((el.clientWidth / remPx()) * 10) / 10); };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  const tree = useMemo(() => steps(top, step, index), [top, step, index]);
  const { nodes, height, nodeW } = useMemo(() => place(tree, order, width), [tree, order, width]);
  if (!tree.kids.length) return null;

  const mid = (n: Placed) => n.y + NODE_H / 2;
  const tip = `chain-${uid}`;
  const lines = nodes.filter((n) => n.parent).map((n) => {
    const p = n.parent!;
    // a is the card on the left of the tie, b the one on the right. The arrow points towards the goal.
    const [a, b] = n.col < p.col ? [n, p] : [p, n];
    const toGoalAtEnd = b === p;
    const word = order === 'goal' ? n.link.how : FORWARD[n.link.how] ?? n.link.how;
    const ax = a.x + nodeW;
    if (a.band === b.band) {
      const bend = (b.x - ax) / 2;
      return { key: n.link.id, d: `M${ax} ${mid(a)}C${ax + bend} ${mid(a)} ${b.x - bend} ${mid(b)} ${b.x} ${mid(b)}`, toGoalAtEnd, word, lx: ax + bend, ly: (mid(a) + mid(b)) / 2 };
    }
    // Round the end of the row, back along under it, and into the first card of the next row.
    const right = ax + PAD - 0.25;
    const left = b.x - PAD + 0.25;
    const under = Math.max(...nodes.filter((x) => x.band === a.band).map((x) => x.y + NODE_H)) + BAND_GAP / 2;
    const d = `M${ax} ${mid(a)}L${right - TURN} ${mid(a)}Q${right} ${mid(a)} ${right} ${mid(a) + TURN}L${right} ${under - TURN}Q${right} ${under} ${right - TURN} ${under}`
      + `L${left + TURN} ${under}Q${left} ${under} ${left} ${under + TURN}L${left} ${mid(b) - TURN}Q${left} ${mid(b)} ${left + TURN} ${mid(b)}L${b.x} ${mid(b)}`;
    return { key: n.link.id, d, toGoalAtEnd, word, lx: (left + right) / 2, ly: under };
  });

  return (
    <div className="chn-box">
      <div className="row gap-2 chn-head">
        <p className="label chn-title">How the player gets there</p>
        <span className="spacer" />
        <SegmentedControl label="Order of the chain" value={order} onChange={setOrder} options={[{ value: 'forward', label: 'In order' }, { value: 'goal', label: 'Goal first' }]} />
      </div>
      <div ref={box} className="chn" style={{ height: `${height}rem` }}>
        <svg className="chn-lines" width={`${width}rem`} height={`${height}rem`} viewBox={`0 0 ${width} ${height}`} aria-hidden>
          <defs><marker id={tip} viewBox="0 0 10 10" refX="9.5" refY="5" markerUnits="userSpaceOnUse" markerWidth="0.6" markerHeight="0.6" orient="auto-start-reverse"><path d="M0 1 10 5 0 9Z" /></marker></defs>
          {lines.map((l) => <path key={l.key} d={l.d} className="chn-line" markerEnd={l.toGoalAtEnd ? `url(#${tip})` : undefined} markerStart={l.toGoalAtEnd ? undefined : `url(#${tip})`} />)}
        </svg>
        {lines.map((l) => <span key={l.key} className="chn-word" style={{ left: `${l.lx}rem`, top: `${l.ly}rem` }}>{l.word}</span>)}
        {nodes.map((n) => {
          const e = index.byId.get(n.link.id);
          return (
            <div key={n.link.id} className={cx('chn-node', !n.parent && 'is-goal')} data-hue={(e && COLLECTION_BY_KEY[e.type]?.hue) ?? 'slate'}
              style={{ left: `${n.x}rem`, top: `${n.y}rem`, width: `${nodeW}rem`, height: `${NODE_H}rem` }}>
              <EntityArt id={n.link.id} shape="square" />
              <div className="chn-text">
                <span className="chn-name clamp-2"><EntityLink id={n.link.id} /></span>
                <State id={n.link.id} step={step} play={play} index={index} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
