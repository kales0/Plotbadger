// Who is connected to whom: the reference index folded into one tie per pair of entries, plus the
// writes that add and remove connections. Used by the Connections view and MiniGraph.

import type { CollectionKey, Entity, Link } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex, RefEdge } from '../../../shared/graph.ts';
import { orderedBeats } from '../../../shared/access.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { byName, patchEntity, useBadger } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import { asNumber, asString, asStrings } from '../../lib/util.ts';

export type Via = RefEdge['via'];

/** Everything that connects two entries, in either direction. `a` sorts before `b`. */
export interface Tie { id: string; a: string; b: string; edges: RefEdge[] }

export interface Web {
  nodes: Map<string, Entity>;
  ties: Tie[];
  near: Map<string, Tie[]>;
}

export const otherEnd = (tie: Tie, id: string): string => (tie.a === id ? tie.b : tie.a);
export const pointsTo = (tie: Tie, id: string): boolean => tie.edges.some((e) => e.to === id);

/** The strongest kind of connection in a tie decides how its line is drawn. */
export const viaOf = (tie: Tie): Via => (tie.edges.some((e) => e.via === 'field') ? 'field' : tie.edges.some((e) => e.via === 'link') ? 'link' : 'mention');

/** The relations of a tie in words. A plain mention is only named when it is all there is. */
export function tieLabel(tie: Tie): string {
  const rels = [...new Set(tie.edges.map((e) => e.rel))];
  const strong = rels.filter((r) => r !== 'mentions');
  return (strong.length ? strong : rels).join(', ');
}

/** All entries of the active branch and the ties between them. */
export function buildWeb(index: BadgerIndex, branch: string | null, opts: { showCut: boolean; hideVia: string[]; /** Included even when cut or outside the branch: the entry she asked to see. */ keep?: string }): Web {
  const nodes = new Map<string, Entity>();
  for (const e of index.byId.values()) {
    if (COLLECTION_BY_KEY[e.type] && (e.id === opts.keep || ((opts.showCut || e.status !== 'cut') && inBranch(e, branch, index)))) nodes.set(e.id, e);
  }
  const byPair = new Map<string, Tie>();
  for (const id of nodes.keys()) {
    for (const edge of index.out.get(id) ?? []) {
      if (!nodes.has(edge.to) || opts.hideVia.includes(edge.via)) continue;
      const [a, b] = edge.from < edge.to ? [edge.from, edge.to] : [edge.to, edge.from];
      const key = `${a}|${b}`;
      const tie = byPair.get(key);
      if (tie) tie.edges.push(edge);
      else byPair.set(key, { id: key, a, b, edges: [edge] });
    }
  }
  const near = new Map<string, Tie[]>();
  const add = (id: string, tie: Tie) => { const list = near.get(id); if (list) list.push(tie); else near.set(id, [tie]); };
  for (const tie of byPair.values()) { add(tie.a, tie); add(tie.b, tie); }
  return { nodes, ties: [...byPair.values()], near };
}

export interface Reached { hop: number; parent?: string }

/** Everything within `depth` steps, stopping at entries of a hidden collection. */
export function reach(web: Web, focus: string, depth: number, hidden: string[], limit = Infinity): { found: Map<string, Reached>; more: number } {
  const found = new Map<string, Reached>([[focus, { hop: 0 }]]);
  let more = 0;
  let frontier = [focus];
  for (let hop = 1; hop <= depth; hop++) {
    const next: string[] = [];
    const left = new Set<string>();
    for (const id of frontier) for (const tie of web.near.get(id) ?? []) {
      const to = otherEnd(tie, id);
      if (found.has(to) || hidden.includes(web.nodes.get(to)?.type ?? '')) continue;
      if (found.size > limit) { left.add(to); continue; }
      found.set(to, { hop, parent: id });
      next.push(to);
    }
    more += left.size;
    frontier = next;
  }
  return { found, more };
}

/** The entry to start from: the best connected one. A branch only collects tags, so it is not a candidate. */
export function busiest(web: Web): string | undefined {
  let best: string | undefined;
  let most = -1;
  for (const [id, e] of web.nodes) {
    const n = e.type === 'branches' ? -1 : web.near.get(id)?.length ?? 0;
    if (n > most) { most = n; best = id; }
  }
  return best ?? web.nodes.keys().next().value;
}

export interface TypeGroup { type: CollectionKey; items: Entity[] }

/**
 * Group by collection in the app's usual order: beats in telling order, acts by number, the rest by name.
 * With a story focus, what belongs to it leads its group; beats and acts keep telling order all the same.
 */
export function groupByType(list: Entity[], rank: Map<string, number>, focus?: StoryFocus): TypeGroup[] {
  const groups = new Map<CollectionKey, Entity[]>();
  for (const e of list) { const g = groups.get(e.type); if (g) g.push(e); else groups.set(e.type, [e]); }
  const at = (e: Entity) => rank.get(e.id) ?? (e.type === 'acts' ? asNumber(e.order) : undefined) ?? 1e9;
  return COLLECTION_KEYS.filter((k) => groups.has(k)).map((type) => {
    const items = (groups.get(type) ?? []).sort((x, y) => at(x) - at(y) || byName(x, y));
    return { type, items: focus && type !== 'beats' && type !== 'acts' ? focus.sort(items) : items };
  });
}

/** Position of every beat in the order the story is told. */
export function storyRank(index: BadgerIndex, branch: string | null): Map<string, number> {
  return new Map(orderedBeats(index, branch).map((b, i) => [b.id, i]));
}

/** The act a beat belongs to, looking up through the beats it is part of. */
export function actOfBeat(beat: Entity, index: BadgerIndex): string {
  const seen = new Set<string>();
  for (let cur: Entity | undefined = beat; cur && !seen.has(cur.id); cur = index.byId.get(asString(cur.parent))) {
    seen.add(cur.id);
    const act = asString(cur.act);
    if (index.byId.get(act)?.type === 'acts') return act;
  }
  return '';
}

// ───────────────────────── writing ─────────────────────────

const now = (id: string): Entity | undefined => useBadger.getState().entities[id];
const nameOf = (id: string): string => asString(now(id)?.name) || id;
const rawLinks = (id: string): unknown[] => { const v: unknown = now(id)?.links; return Array.isArray(v) ? v : []; };
const isRow = (r: unknown): r is Link => r !== null && typeof r === 'object';

export function addLink(from: string, to: string, rel: string): void {
  const link: Link = { to, rel: rel.trim() || 'related to' };
  const undo = () => {
    const rows = rawLinks(from);
    const at = rows.findLastIndex((r) => isRow(r) && r.to === link.to && r.rel === link.rel);
    if (at >= 0) void patchEntity(from, { links: rows.filter((_, i) => i !== at) as Link[] }).catch(() => undefined);
  };
  patchEntity(from, { links: [...rawLinks(from), link] as Link[] })
    .then(() => toast(`${nameOf(from)} ${link.rel} ${nameOf(to)}`, { tone: 'ok', icon: 'Link2', action: { label: 'Undo', run: undo } }))
    .catch(() => undefined);
}

/** The top-level field an edge comes from, when that field is nothing but references. */
function plainField(edge: RefEdge): { key: string; many: boolean } | undefined {
  if (edge.via !== 'field' || !edge.field) return undefined;
  if (edge.field === 'branches') return { key: 'branches', many: true };
  const from = now(edge.from);
  const def = from && COLLECTION_BY_KEY[from.type]?.fields.find((f) => f.key === edge.field);
  return def?.type === 'ref' ? { key: def.key, many: false } : def?.type === 'refs' ? { key: def.key, many: true } : undefined;
}

/** Mentions live inside prose, and rows (a beat's next step, a relationship) hold more than the reference: those are edited in the entry. */
export const canRemove = (edge: RefEdge): boolean => edge.via === 'link' || !!plainField(edge);

export function removeEdge(edge: RefEdge): void {
  const done = (undo: () => void) => toast('Connection removed', { icon: 'Unplug', detail: `${nameOf(edge.from)} ${edge.rel} ${nameOf(edge.to)}`, action: { label: 'Undo', run: undo } });
  const save = (patch: Record<string, unknown>) => patchEntity(edge.from, patch as Partial<Entity>);
  if (edge.via === 'link') {
    const rows = rawLinks(edge.from);
    const row = rows.find((r) => isRow(r) && r.to === edge.to && (r.rel || 'related to') === edge.rel);
    if (!row) return;
    save({ links: rows.filter((r) => r !== row) })
      .then(() => done(() => { void save({ links: [...rawLinks(edge.from), row] }).catch(() => undefined); }))
      .catch(() => undefined);
    return;
  }
  const field = plainField(edge);
  if (!field) return;
  const { key, many } = field;
  const list = () => asStrings(now(edge.from)?.[key]);
  const rest = list().filter((x) => x !== edge.to);
  save({ [key]: many && rest.length ? rest : null })
    .then(() => done(() => { void save({ [key]: many ? [...list(), edge.to] : edge.to }).catch(() => undefined); }))
    .catch(() => undefined);
}

/** Name of the field a connection is written in, for "Edit in …". */
export function fieldNameOf(edge: RefEdge): string {
  const key = edge.field?.split('.')[0] ?? '';
  const from = now(edge.from);
  const def = from && COLLECTION_BY_KEY[from.type];
  if (key === 'summary') return def?.summaryLabel ?? 'Summary';
  if (key === 'body') return def?.bodyLabel ?? 'Text';
  if (key === 'rationale') return 'Reasoning';
  if (key === 'notes') return 'Notes';
  return def?.fields.find((f) => f.key === key)?.label ?? key;
}
