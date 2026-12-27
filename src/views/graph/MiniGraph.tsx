// One entry and its direct connections as a small picture, light enough to sit in every entry's editor.
// Plain SVG lines under positioned pills; sizes are rem. Renders nothing when there are no connections.

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { RefEdge } from '../../../shared/graph.ts';
import { showEntry } from '../../lib/home.ts';
import { navigate } from '../../lib/router.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asString, clamp, cx, remPx } from '../../lib/util.ts';
import { useScale } from '../../lib/scale.ts';
import { Icon } from '../../ui/index.ts';
import { groupByType, storyRank } from './ties.ts';
import './MiniGraph.css';

const ROW = 1.875;
const PILL_H = 1.5;
const GROUP_GAP = 0.375;
const LABEL_LIMIT = 8;

interface Neighbour { entity: Entity; rels: string[]; into: boolean; outOf: boolean }
interface Line { key: string; type: CollectionKey; entity?: Entity; more?: number; whole?: boolean; label?: string; /** The relations one by one, for the picture that gives each a line. */ rels?: string[]; into: boolean; outOf: boolean }

function neighboursOf(id: string, out: RefEdge[], into: RefEdge[], find: (id: string) => Entity | undefined): Map<string, Neighbour> {
  const all = new Map<string, Neighbour>();
  const add = (other: string, rel: string, inwards: boolean) => {
    const entity = find(other);
    if (!entity || other === id) return;
    const n = all.get(other) ?? { entity, rels: [], into: false, outOf: false };
    if (!n.rels.includes(rel)) n.rels.push(rel);
    if (inwards) n.into = true; else n.outOf = true;
    all.set(other, n);
  };
  for (const e of out) add(e.to, e.rel, false);
  for (const e of into) add(e.from, e.rel, true);
  return all;
}

// ───────────── the picture sized to what it says (`roomy`) ─────────────

/** What a pill takes besides its name: padding, icon, gap and border. */
const CHROME = 2.25;
/** A pill whose name runs onto a second line. */
const PILL_TALL = 2.375;
const LABEL_LINE = 1;
/** Between a pill and the words on its line; the arrow head stands here. */
const LABEL_GAP = 0.75;
/** How much of a line stays visible, at the least and when there is room. */
const RUN_MIN = 2;
const RUN_WIDE = 3.5;
const ROW_GAP = 0.375;
const MOST_RELS = 3;

interface Spot { line: Line; name: string; x: number; y: number; w: number; h: number; tall: boolean; d: string; left: boolean; /** Where the words stand: their edge next to the pill, and their middle. */ lx: number; ly: number; lw: number; words: string[] }
interface Plan { h: number; mine: number; meX: number; meH: number; meTall: boolean; named: boolean; spots: Spot[] }

let ruler: CanvasRenderingContext2D | null | undefined;

/** Width of a text in rem, measured in the font of the page. Without a canvas it is guessed from its length. */
function textWidths(): (text: string, weight: number, size: number) => number {
  const css = getComputedStyle(document.documentElement);
  const family = getComputedStyle(document.body).fontFamily;
  if (ruler === undefined) ruler = document.createElement('canvas').getContext('2d');
  const pen = ruler;
  const token = (name: string, fallback: number) => { const v = parseFloat(css.getPropertyValue(name)); return Number.isFinite(v) ? v : fallback; };
  const sizes = [token('--fs-meta', 0.75), token('--fs-body', 0.875)];
  const weights = [token('--fw-regular', 400), token('--fw-medium', 500), token('--fw-semi', 600)];
  return (text, weight, size) => {
    if (!pen) return text.length * sizes[size] * 0.56;
    // Measured at 16px to the rem, so the answer does not depend on the zoom of the page.
    pen.font = `${weights[weight]} ${sizes[size] * 16}px ${family}`;
    return (pen.measureText(text).width / 16) * 1.04;
  };
}

const lineName = (line: Line): string => {
  const d = COLLECTION_BY_KEY[line.type];
  return line.entity ? asString(line.entity.name) || line.entity.id : line.whole ? `${line.more} ${(line.more === 1 ? d.singular : d.plural).toLowerCase()}` : `+${line.more} more`;
};

/**
 * Lays the picture out from what has to be read in it. Each relation stands beside its own pill, one to a line, so
 * no two of them meet; a name gets a second line before it is cut; and when two sides would cramp the names,
 * everything goes to one side and the picture grows taller instead.
 */
function planRoomy(width: number, sides: { left: Line[][]; right: Line[][]; all: Line[][] }, meName: string): Plan {
  const text = textWidths();
  const wordsOf = (line: Line): string[] => {
    const rels = line.rels ?? [];
    return rels.length > MOST_RELS ? [...rels.slice(0, MOST_RELS - 1), `+${rels.length - MOST_RELS + 1} more`] : rels;
  };
  const measure = (groups: Line[][]) => {
    const lines = groups.flat();
    const names = new Map(lines.map((l) => [l.key, text(lineName(l), 1, 0)]));
    const words = Math.max(0, ...lines.flatMap((l) => wordsOf(l).map((w) => text(w, 0, 0) + 0.6)));
    return { names, words, want: clamp(Math.max(0, ...names.values()) + CHROME, 5, 15) };
  };
  const meWidth = text(meName, 2, 1) + 3.25;

  const build = (groups: Line[][], left: boolean, pillX: number, pillW: number, wordsW: number, from: number, names: Map<string, number>) => {
    const rows = groups.map((g) => g.map((line) => {
      const tall = (names.get(line.key) ?? 0) > pillW - CHROME;
      const words = wordsW ? wordsOf(line) : [];
      const h = tall ? PILL_TALL : PILL_H;
      return { line, tall, words, h, row: Math.max(h, words.length * LABEL_LINE) + ROW_GAP };
    }));
    const total = rows.reduce((n, g) => n + g.reduce((m, r) => m + r.row, 0), 0) + Math.max(0, rows.length - 1) * GROUP_GAP;
    return {
      total,
      place: (h: number): Spot[] => {
        let y = (h - total) / 2;
        return rows.flatMap((g, i) => {
          if (i) y += GROUP_GAP;
          return g.map((r): Spot => {
            const mid = y + r.row / 2;
            y += r.row;
            const start = { x: from, y: h / 2 };
            const end = { x: left ? pillW : pillX, y: mid };
            const bend = (end.x - start.x) / 2;
            return {
              line: r.line, name: lineName(r.line), x: pillX, y: mid - r.h / 2, w: pillW, h: r.h, tall: r.tall, left,
              d: `M${start.x} ${start.y}C${start.x + bend} ${start.y} ${end.x - bend} ${end.y} ${end.x} ${end.y}`,
              lx: left ? pillW + LABEL_GAP : pillX - LABEL_GAP, ly: mid, lw: wordsW, words: r.words,
            };
          });
        });
      },
    };
  };
  const finish = (mine: number, meX: number, named: boolean, parts: ReturnType<typeof build>[]): Plan => {
    const meTall = named && meWidth > mine;
    const meH = meTall ? 3 : 2.25;
    const h = Math.max(meH, ...parts.map((p) => p.total)) + 0.25;
    return { h, mine, meX, meH, meTall, named, spots: parts.flatMap((p) => p.place(h)) };
  };

  // Both sides, if every name can be read there.
  if (sides.left.length && sides.right.length) {
    const [l, r] = [measure(sides.left), measure(sides.right)];
    const mine = clamp(meWidth, 6, 11);
    const part = (m: typeof l) => (m.words ? m.words + LABEL_GAP : 0);
    const [needL, needR] = [l.want + part(l) + RUN_WIDE, r.want + part(r) + RUN_WIDE];
    const room = width - mine;
    const [roomL, roomR] = room >= needL + needR ? [needL, needR] : [(room * needL) / (needL + needR), (room * needR) / (needL + needR)];
    const [pillL, pillR] = [Math.min(l.want, roomL - part(l) - RUN_MIN), Math.min(r.want, roomR - part(r) - RUN_MIN)];
    if (pillL >= Math.min(l.want, 8) && pillR >= Math.min(r.want, 8)) {
      return finish(mine, roomL, true, [
        build(sides.left, true, 0, pillL, l.words, roomL, l.names),
        build(sides.right, false, roomL + mine + roomR - pillR, pillR, r.words, roomL + mine, r.names),
      ]);
    }
  }

  // Otherwise the entry stands on the left and everything it is connected to runs down the right.
  const m = measure(sides.all);
  const named = width >= 18;
  const mine = named ? clamp(meWidth, 5, Math.max(5, Math.min(11, width * 0.3))) : 2.25;
  const room = width - mine;
  let words = m.words;
  let pill = Math.min(m.want, room - (words ? words + LABEL_GAP : 0) - RUN_MIN);
  // No room for the words as well: the names matter more, and each pill still says its relation when pointed at.
  if (words && pill < Math.min(m.want, 7)) { words = 0; pill = Math.min(m.want, room - RUN_MIN); }
  pill = Math.max(4, pill);
  const part = words ? words + LABEL_GAP : 0;
  const run = clamp(room - part - pill, RUN_MIN, RUN_WIDE);
  return finish(mine, 0, named, [build(sides.all, false, mine + run + part, pill, words, mine, m.names)]);
}

export interface MiniGraphProps {
  id: string;
  height?: number;
  /** Click on a neighbour. Default: go to it on its own page. */
  onPick?: (id: string) => void;
  /** Size the picture to what it says instead of to `height`: every relation readable, names on up to two lines. */
  roomy?: boolean;
}

export function MiniGraph({ id, height = 14, onPick, roomy }: MiniGraphProps) {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  useScale();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(30);
  const me = index.byId.get(id);

  const near = useMemo(() => neighboursOf(id, index.out.get(id) ?? [], index.in.get(id) ?? [], (x) => {
    const e = index.byId.get(x);
    return e && inBranch(e, branch, index) ? e : undefined;
  }), [id, index, branch]);
  const some = !!me && near.size > 0;

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => { if (el.clientWidth) setWidth(Math.round((el.clientWidth / remPx()) * 10) / 10); };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [some]);

  const sides = useMemo(() => {
    const perSide = roomy ? 99 : Math.max(2, Math.floor(height / ROW));
    const groups = groupByType([...near.values()].map((n) => n.entity), storyRank(index, branch)).map((g) => ({ ...g, show: g.items.length }));
    const rows = (g: { items: Entity[]; show: number }) => (g.show < g.items.length ? g.show + 1 : g.show);
    // Trim the group taking most room until everything fits on the two sides.
    let total = groups.reduce((n, g) => n + rows(g), 0);
    while (total > perSide * 2) {
      const big = groups.reduce((a, b) => (rows(b) > rows(a) ? b : a));
      if (rows(big) <= 1) break;
      big.show = big.show === big.items.length ? big.show - 2 : big.show - 1;
      total = groups.reduce((n, g) => n + rows(g), 0);
    }
    const lines = groups.map((g): Line[] => {
      const list = g.items.slice(0, Math.max(0, g.show)).map((entity): Line => {
        const n = near.get(entity.id);
        const strong = n?.rels.filter((r) => r !== 'mentions') ?? [];
        const rels = strong.length ? strong : ['mentions'];
        return { key: entity.id, type: g.type, entity, into: !!n?.into, outOf: !!n?.outOf, rels, label: roomy || near.size <= LABEL_LIMIT ? rels.join(', ') : undefined };
      });
      if (list.length < g.items.length) list.push({ key: `more-${g.type}`, type: g.type, more: g.items.length - list.length, whole: !list.length, into: false, outOf: false });
      return list;
    });
    // The groups in their own order, before the sides below take them apart.
    const all = lines.map((g) => [...g]);
    // Fill the left side first, then the right, breaking between collections where it stays balanced.
    const left: Line[][] = [];
    const right: Line[][] = [];
    const size = (s: Line[][]) => s.reduce((n, g) => n + g.length, 0);
    for (const g of [...lines].sort((a, b) => b.length - a.length)) (size(right) <= size(left) ? right : left).push(g);
    if (!left.length && right[0]?.length > 3) left.push(right[0].splice(0, Math.floor(right[0].length / 2)));
    // Two big groups can still overfill one side: move the overflow across.
    while (size(right) > perSide && size(left) < size(right) - 1) { const g = right[0]; const x = g.pop(); if (!x) break; left.push([x]); }
    while (size(left) > perSide && size(right) < size(left) - 1) { const g = left[0]; const x = g.pop(); if (!x) break; right.push([x]); }
    return { left: left.filter((g) => g.length), right: right.filter((g) => g.length), all };
  }, [near, index, branch, height, roomy]);

  if (!some) return null;

  const def = COLLECTION_BY_KEY[me.type];
  const pick = (line: Line) => { if (line.entity) (onPick ?? showEntry)(line.entity.id); else navigate('graph', undefined, { focus: id }); };

  if (roomy) {
    const plan = planRoomy(width, sides, asString(me.name) || id);
    const arrow = `mini-${uid}`;
    return (
      <div ref={box} className="mini" style={{ height: `${plan.h}rem` }}>
        <svg className="mini-lines" width={`${width}rem`} height={`${plan.h}rem`} viewBox={`0 0 ${width} ${plan.h}`} aria-hidden>
          <defs><marker id={arrow} viewBox="0 0 10 10" refX="9.5" refY="5" markerUnits="userSpaceOnUse" markerWidth="0.55" markerHeight="0.55" orient="auto-start-reverse"><path d="M0 1 10 5 0 9Z" /></marker></defs>
          {plan.spots.map(({ line, d }) => <path key={line.key} d={d} className="mini-line" data-hue={COLLECTION_BY_KEY[line.type].hue} markerEnd={line.outOf ? `url(#${arrow})` : undefined} markerStart={line.into ? `url(#${arrow})` : undefined} />)}
        </svg>
        {plan.spots.map((s) => s.words.length > 0 && (
          <span key={s.line.key} className="mini-label" style={{ left: `${s.lx}rem`, top: `${s.ly}rem`, maxWidth: `${s.lw}rem`, transform: s.left ? 'translateY(-50%)' : 'translate(-100%, -50%)', textAlign: s.left ? 'left' : 'right' }}>
            {s.words.map((w, i) => <span key={i} className="truncate" style={{ display: 'block' }}>{w}</span>)}
          </span>
        ))}
        <div className="mini-me" data-hue={def?.hue} title={asString(me.name)} style={{ left: `${plan.meX}rem`, top: `${(plan.h - plan.meH) / 2}rem`, width: `${plan.mine}rem`, height: `${plan.meH}rem`, padding: plan.named ? '0 0.75rem' : 0, lineHeight: 'var(--lh-tight)' }}>
          <Icon name={def?.icon ?? 'Circle'} size="md" />{plan.named && <span className={plan.meTall ? 'clamp-2' : 'truncate'}>{asString(me.name)}</span>}
        </div>
        {plan.spots.map((s) => {
          const d = COLLECTION_BY_KEY[s.line.type];
          return (
            <button key={s.line.key} type="button" data-hue={d.hue} title={s.line.label ? `${s.line.label}: ${s.name}` : s.name}
              style={{ left: `${s.x}rem`, top: `${s.y}rem`, width: `${s.w}rem`, ...(s.tall ? { height: `${s.h}rem`, borderRadius: 'var(--r-md)', textAlign: 'left', lineHeight: 'var(--lh-tight)' } : null) }}
              className={cx('mini-pill', !s.line.entity && 'is-more', s.line.entity?.status === 'cut' && 'is-cut')} onClick={() => pick(s.line)}>
              <Icon name={d.icon} size="sm" /><span className={cx(s.tall ? 'clamp-2' : 'truncate', 'ent-name')}>{s.name}</span>
            </button>
          );
        })}
      </div>
    );
  }
  const tall = (s: Line[][]) => s.reduce((n, g) => n + g.length * ROW, 0) + Math.max(0, s.length - 1) * GROUP_GAP;
  const h = Math.max(tall(sides.left), tall(sides.right), 2.5) + 0.25;
  const named = width >= 40;
  const mine = named ? 11 : 2.25;
  const oneSided = !sides.left.length;
  const cx0 = oneSided ? mine / 2 + 0.25 : width / 2;
  const room = oneSided ? width - mine - 0.25 : (width - mine) / 2;
  const pillW = clamp(room * (oneSided ? 0.55 : 0.62), 5, 15);
  const place = (side: Line[][], left: boolean) => {
    let y = (h - tall(side)) / 2;
    return side.flatMap((g, i) => {
      if (i) y += GROUP_GAP;
      return g.map((line) => {
        const mid = y + ROW / 2;
        y += ROW;
        const x = left ? 0 : width - pillW;
        const from = { x: left ? cx0 - mine / 2 : cx0 + mine / 2, y: h / 2 };
        const to = { x: left ? pillW : x, y: mid };
        const bend = (to.x - from.x) / 2;
        return { line, x, y: mid - PILL_H / 2, d: `M${from.x} ${from.y}C${from.x + bend} ${from.y} ${to.x - bend} ${to.y} ${to.x} ${to.y}`, lx: from.x + bend * 1.16, ly: from.y + (to.y - from.y) * 0.62 };
      });
    });
  };
  const all = [...place(sides.left, true), ...place(sides.right, false)];
  const tip = `mini-${uid}`;

  return (
    <div ref={box} className="mini" style={{ height: `${h}rem` }}>
      <svg className="mini-lines" width={`${width}rem`} height={`${h}rem`} viewBox={`0 0 ${width} ${h}`} aria-hidden>
        <defs><marker id={tip} viewBox="0 0 10 10" refX="9.5" refY="5" markerUnits="userSpaceOnUse" markerWidth="0.55" markerHeight="0.55" orient="auto-start-reverse"><path d="M0 1 10 5 0 9Z" /></marker></defs>
        {all.map(({ line, d }) => <path key={line.key} d={d} className="mini-line" data-hue={COLLECTION_BY_KEY[line.type].hue} markerEnd={line.outOf ? `url(#${tip})` : undefined} markerStart={line.into ? `url(#${tip})` : undefined} />)}
      </svg>
      {all.map(({ line, lx, ly }) => line.label && <span key={line.key} className="mini-label truncate" style={{ left: `${lx}rem`, top: `${ly}rem`, maxWidth: `${Math.max(2, room - pillW - 0.75)}rem` }}>{line.label}</span>)}
      <div className="mini-me" data-hue={def?.hue} title={asString(me.name)} style={{ left: `${cx0 - mine / 2}rem`, top: `${h / 2 - 1.125}rem`, width: `${mine}rem`, padding: named ? '0 0.75rem' : 0 }}>
        <Icon name={def?.icon ?? 'Circle'} size="md" />{named && <span className="truncate">{asString(me.name)}</span>}
      </div>
      {all.map(({ line, x, y }) => {
        const d = COLLECTION_BY_KEY[line.type];
        const name = line.entity ? asString(line.entity.name) || line.entity.id : line.whole ? `${line.more} ${(line.more === 1 ? d.singular : d.plural).toLowerCase()}` : `+${line.more} more`;
        return (
          <button key={line.key} type="button" data-hue={d.hue} title={line.label ? `${line.label}: ${name}` : name} style={{ left: `${x}rem`, top: `${y}rem`, width: `${pillW}rem` }}
            className={cx('mini-pill', !line.entity && 'is-more', line.entity?.status === 'cut' && 'is-cut')}
            onClick={() => pick(line)}>
            <Icon name={d.icon} size="sm" /><span className="truncate ent-name">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
