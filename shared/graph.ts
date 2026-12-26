// Plotbadger — the reference graph. Every connection between entities is derived here from
// (1) schema ref/refs fields, including refs inside 'objects' rows, (2) free-form Entity.links,
// (3) [[id]] mentions inside any text. Views never compute backlinks themselves; they use the index.
// Erasable TypeScript only.

import type { CollectionKey, Entity } from './types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS } from './schema.ts';
import type { FieldDef } from './schema.ts';

export interface RefEdge {
  from: string;
  to: string;
  rel: string;                         // verb, reads "from <rel> to"
  via: 'field' | 'link' | 'mention';
  field?: string;                      // field key (dot path for object rows: "next.to")
  note?: string;
}

export interface BadgerIndex {
  byId: Map<string, Entity>;
  byType: Record<CollectionKey, Entity[]>;
  out: Map<string, RefEdge[]>;         // edges leaving an entity
  in: Map<string, RefEdge[]>;          // edges arriving at an entity (backlinks)
  broken: RefEdge[];                   // edges whose target does not exist
}

const MENTION = /\[\[([a-z]+-[a-z0-9-]+)(?:\|[^\]]*)?\]\]/g;

/** Entity ids mentioned as [[id]] or [[id|label]] in a piece of text. */
export function extractMentions(text: unknown): string[] {
  if (typeof text !== 'string' || text.indexOf('[[') < 0) return [];
  const ids: string[] = [];
  for (const m of text.matchAll(MENTION)) ids.push(m[1]);
  return ids;
}

function fieldEdges(from: string, def: FieldDef, value: unknown, path: string, out: RefEdge[]): void {
  if (value == null || def.arranges) return;
  const rel = def.rel ?? def.label.toLowerCase();
  if (def.type === 'ref') {
    if (typeof value === 'string' && value) out.push({ from, to: value, rel, via: 'field', field: path });
  } else if (def.type === 'refs') {
    if (Array.isArray(value)) for (const v of value) if (typeof v === 'string' && v) out.push({ from, to: v, rel, via: 'field', field: path });
  } else if (def.type === 'objects') {
    if (Array.isArray(value)) for (const row of value) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      const note = typeof r.label === 'string' ? r.label : typeof r.rel === 'string' ? r.rel : typeof r.note === 'string' ? r.note : undefined;
      for (const sub of def.fields ?? []) {
        const before = out.length;
        fieldEdges(from, sub, r[sub.key], `${path}.${sub.key}`, out);
        if (note) for (let i = before; i < out.length; i++) if (out[i].via === 'field') out[i].note = note;
      }
    }
  } else if (def.type === 'longtext' || def.type === 'text') {
    for (const to of extractMentions(value)) out.push({ from, to, rel: 'mentions', via: 'mention', field: path });
  } else if (def.type === 'list') {
    if (Array.isArray(value)) for (const v of value) for (const to of extractMentions(v)) out.push({ from, to, rel: 'mentions', via: 'mention', field: path });
  }
}

/** Hand-written JSON can put anything anywhere: treat a non-array as empty. */
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** All outgoing edges of one entity (duplicates removed, self-references dropped). */
export function entityEdges(e: Entity): RefEdge[] {
  const out: RefEdge[] = [];
  const def = COLLECTION_BY_KEY[e.type];
  if (def) for (const f of def.fields) fieldEdges(e.id, f, e[f.key], f.key, out);
  for (const b of arr(e.branches)) if (typeof b === 'string' && b) out.push({ from: e.id, to: b, rel: 'in branch', via: 'field', field: 'branches' });
  for (const l of arr(e.links) as Entity['links'] & object) if (l && typeof l === 'object' && typeof l.to === 'string' && l.to) out.push({ from: e.id, to: l.to, rel: l.rel || 'related to', via: 'link', note: l.note });
  for (const key of ['summary', 'body'] as const) for (const to of extractMentions(e[key])) out.push({ from: e.id, to, rel: 'mentions', via: 'mention', field: key });
  if (e.rationale && typeof e.rationale === 'object') {
    for (const to of extractMentions(e.rationale.seed)) out.push({ from: e.id, to, rel: 'mentions', via: 'mention', field: 'rationale' });
    for (const s of arr(e.rationale.chain) as { text?: unknown }[]) for (const to of extractMentions(s?.text)) out.push({ from: e.id, to, rel: 'mentions', via: 'mention', field: 'rationale' });
  }
  for (const n of arr(e.notes) as { text?: unknown }[]) for (const to of extractMentions(n?.text)) out.push({ from: e.id, to, rel: 'mentions', via: 'mention', field: 'notes' });
  const seen = new Set<string>();
  return out.filter((x) => {
    if (x.to === e.id) return false;
    const k = `${x.to}|${x.rel}|${x.field ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function buildIndex(entities: Entity[]): BadgerIndex {
  const byId = new Map<string, Entity>();
  const byType = Object.fromEntries(COLLECTION_KEYS.map((k) => [k, [] as Entity[]])) as Record<CollectionKey, Entity[]>;
  for (const e of entities) {
    byId.set(e.id, e);
    (byType[e.type] ??= []).push(e);
  }
  const out = new Map<string, RefEdge[]>();
  const inn = new Map<string, RefEdge[]>();
  const broken: RefEdge[] = [];
  for (const e of entities) {
    const edges = entityEdges(e);
    out.set(e.id, edges);
    for (const edge of edges) {
      if (!byId.has(edge.to)) { broken.push(edge); continue; }
      let list = inn.get(edge.to);
      if (!list) inn.set(edge.to, (list = []));
      list.push(edge);
    }
  }
  return { byId, byType, out, in: inn, broken };
}

/** A branch and all the branches it was forked from (nearest first). */
export function branchLineage(branchId: string, index: BadgerIndex): string[] {
  const chain: string[] = [];
  let cur: string | undefined = branchId;
  while (cur && !chain.includes(cur)) {
    chain.push(cur);
    const parent: unknown = index.byId.get(cur)?.parent;
    cur = typeof parent === 'string' ? parent : undefined;
  }
  return chain;
}

/**
 * Is this entity part of the story as seen from `activeBranch`?
 * null = "all branches" view (everything visible). Trunk entities (no branches) are always visible.
 * A branch sees its own entries plus those of every branch it was forked from.
 */
export function inBranch(e: Entity, activeBranch: string | null, index: BadgerIndex): boolean {
  if (e.type === 'branches') return true;
  if (!activeBranch) return true;
  const own = Array.isArray(e.branches) ? e.branches : [];
  if (own.length === 0) return true;
  const lineage = branchLineage(activeBranch, index);
  return own.some((b) => lineage.includes(b));
}

/** Entities within `depth` hops of `id` (both directions), excluding `id` itself. Used by export and the graph view. */
export function neighbourhood(id: string, depth: number, index: BadgerIndex): string[] {
  const seen = new Set<string>([id]);
  let frontier = [id];
  for (let d = 0; d < depth; d++) {
    const next: string[] = [];
    for (const cur of frontier) {
      for (const e of index.out.get(cur) ?? []) if (index.byId.has(e.to) && !seen.has(e.to)) { seen.add(e.to); next.push(e.to); }
      for (const e of index.in.get(cur) ?? []) if (!seen.has(e.from)) { seen.add(e.from); next.push(e.from); }
    }
    frontier = next;
  }
  seen.delete(id);
  return [...seen];
}
