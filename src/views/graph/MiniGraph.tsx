// One entry and its direct connections as a small picture, light enough to sit in every entry's editor.
// Plain SVG lines under positioned pills; sizes are rem. Renders nothing when there are no connections.

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { RefEdge } from '../../../shared/graph.ts';
import { navigate, openEntity } from '../../lib/router.ts';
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
interface Line { key: string; type: CollectionKey; entity?: Entity; more?: number; whole?: boolean; label?: string; into: boolean; outOf: boolean }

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

export function MiniGraph({ id, height = 14 }: { id: string; height?: number }) {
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
    const perSide = Math.max(2, Math.floor(height / ROW));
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
        return { key: entity.id, type: g.type, entity, into: !!n?.into, outOf: !!n?.outOf, label: near.size <= LABEL_LIMIT ? (strong.length ? strong : ['mentions']).join(', ') : undefined };
      });
      if (list.length < g.items.length) list.push({ key: `more-${g.type}`, type: g.type, more: g.items.length - list.length, whole: !list.length, into: false, outOf: false });
      return list;
    });
    // Fill the left side first, then the right, breaking between collections where it stays balanced.
    const left: Line[][] = [];
    const right: Line[][] = [];
    const size = (s: Line[][]) => s.reduce((n, g) => n + g.length, 0);
    for (const g of [...lines].sort((a, b) => b.length - a.length)) (size(right) <= size(left) ? right : left).push(g);
    if (!left.length && right[0]?.length > 3) left.push(right[0].splice(0, Math.floor(right[0].length / 2)));
    // Two big groups can still overfill one side: move the overflow across.
    while (size(right) > perSide && size(left) < size(right) - 1) { const g = right[0]; const x = g.pop(); if (!x) break; left.push([x]); }
    while (size(left) > perSide && size(right) < size(left) - 1) { const g = left[0]; const x = g.pop(); if (!x) break; right.push([x]); }
    return { left: left.filter((g) => g.length), right: right.filter((g) => g.length) };
  }, [near, index, branch, height]);

  if (!some) return null;

  const def = COLLECTION_BY_KEY[me.type];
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
            onClick={() => { if (line.entity) openEntity(line.entity.id); else navigate('graph', undefined, { focus: id }); }}>
            <Icon name={d.icon} size="sm" /><span className="truncate ent-name">{name}</span>
          </button>
        );
      })}
    </div>
  );
}
