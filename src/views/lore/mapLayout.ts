// Where facts stand on the map. Pure; numbers are rem.

import type { Entity } from '../../../shared/types.ts';
import type { FieldOption } from '../../../shared/schema.ts';
import { layoutGraph } from '../../canvas/index.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { asString, clamp } from '../../lib/util.ts';
import { hasProblem, matchesFact } from './loreModel.ts';
import type { Fact, Lore } from './loreModel.ts';

export const FACT_W = 17;
const GAP = 1;
const COLUMN = FACT_W + 5;

export interface MapFilter { category: string[]; certainty: string[]; problems: boolean; search: string }

export interface MapSpot { id: string; x: number; y: number; dim: boolean }
export interface MapHead { key: string; category: string; label: string; count: number; x: number; y: number }
export interface MapLine { id: string; from: string; to: string; kind: 'rests' | 'tension'; dim: boolean }

/** Close to what the browser will measure; only used to leave enough room. */
export function factHeight(e: Entity, weak = 0): number {
  const lines = (text: string, per: number, max: number) => (text ? clamp(Math.ceil(text.length / per), 1, max) : 0);
  return 3.35 + lines(asString(e.name), 30, 3) * 1.14 + lines(asString(e.summary), 40, 4) * 1.17 + weak * 2.6;
}

/** `categories` are the columns, in order. `focus` brings facts of the story focus to the top of the columns below; lines between facts that `view` fades go quiet. */
export function arrangeLore(lore: Lore, filter: MapFilter, categories: FieldOption[], focus: StoryFocus, view: StoryFocus): { spots: MapSpot[]; heads: MapHead[]; lines: MapLine[]; matching: number; looseY: number | null } {
  const picks = (f: Fact) => (!filter.category.length || filter.category.includes(f.category)) && (!filter.certainty.length || filter.certainty.includes(f.certainty)) && (!filter.problems || hasProblem(f));
  const chosen = lore.facts.filter(picks);
  const matching = new Set(chosen.map((f) => f.id));
  // What a chosen fact rests on or clashes with stays visible, faded, or its lines would lead nowhere.
  const context = new Set(chosen.flatMap((f) => [...f.restsOn, ...f.tensions]).filter((id) => !matching.has(id)));
  const entities = new Map<string, Entity>();
  for (const f of lore.facts) if (matching.has(f.id) || context.has(f.id)) entities.set(f.id, f.e);
  for (const e of lore.cut) if (context.has(e.id)) entities.set(e.id, e);

  const found = (id: string) => { const f = lore.byId.get(id); return matching.has(id) && (!filter.search || (!!f && matchesFact(f, filter.search))); };
  const quiet = (a: string, b: string) => (!found(a) && !found(b)) || (view.level(a) === 'out' && view.level(b) === 'out');
  const lines: MapLine[] = [];
  for (const id of entities.keys()) for (const on of lore.byId.get(id)?.restsOn ?? []) {
    if (entities.has(on)) lines.push({ id: `${id}>${on}`, from: on, to: id, kind: 'rests', dim: quiet(id, on) });
  }
  const tied = new Set(lines.flatMap((l) => [l.from, l.to]));
  for (const [a, b] of lore.pairs) if (entities.has(a.id) && entities.has(b.id)) lines.push({ id: `${a.id}~${b.id}`, from: a.id, to: b.id, kind: 'tension', dim: quiet(a.id, b.id) });

  const height = (e: Entity) => factHeight(e, lore.byId.get(e.id)?.weak.length);
  const spots: MapSpot[] = [];
  let bottom = 0;
  let right = 0;
  const chain = [...entities.values()].filter((e) => tied.has(e.id));
  if (chain.length) {
    const at = layoutGraph(chain.map((e) => ({ id: e.id, width: FACT_W, height: height(e) })), lines.filter((l) => l.kind === 'rests').map((l) => ({ source: l.from, target: l.to })), { direction: 'LR', nodeGap: 1.75, rankGap: 9 });
    for (const e of chain) {
      const p = at.get(e.id) ?? { x: 0, y: 0 };
      spots.push({ id: e.id, ...p, dim: !found(e.id) });
      bottom = Math.max(bottom, p.y + height(e));
      right = Math.max(right, p.x + FACT_W);
    }
  }

  const loose = focus.sort([...entities.values()].filter((e) => !tied.has(e.id)));
  const heads: MapHead[] = [];
  if (!loose.length) return { spots, heads, lines, matching: matching.size, looseY: null };
  const looseY = chain.length ? bottom + 3.5 : null;
  const top = looseY === null ? 0 : looseY + 2.5;
  const groups = [...categories.map((c) => ({ value: c.value, label: c.label })), { value: '', label: 'No category' }]
    .map((c) => ({ ...c, items: loose.filter((e) => (categories.some((x) => x.value === e.category) ? asString(e.category) : '') === c.value) })).filter((g) => g.items.length)
    .sort((a, b) => focus.rank(a.items[0].id) - focus.rank(b.items[0].id));
  const tall = groups.map((g) => 2.25 + g.items.reduce((n, e) => n + height(e) + GAP, 0) + 1.5);
  const columns = Math.min(groups.length, Math.max(3, Math.round(right / COLUMN), Math.ceil(Math.sqrt(tall.reduce((a, b) => a + b, 0) * 1.7 / COLUMN))));
  const ends = Array.from({ length: columns }, () => top);
  groups.forEach((g, i) => {
    // Categories in order along the first row, then each under the shortest column.
    const c = i < columns ? i : ends.indexOf(Math.min(...ends));
    const x = c * COLUMN;
    let y = ends[c];
    heads.push({ key: g.value || '-', category: g.value, label: g.label, count: g.items.length, x, y });
    y += 2.25;
    for (const e of g.items) { spots.push({ id: e.id, x, y, dim: !found(e.id) }); y += height(e) + GAP; }
    ends[c] = y + 1.5;
  });
  return { spots, heads, lines, matching: matching.size, looseY };
}
