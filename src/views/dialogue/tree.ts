// The exchanges of a conversation as a tree. Rows are stored flat (`follows` names the row before);
// everything here is pure and tolerates missing, repeated and circular keys, because agents write the
// rows by hand. Structural edits return the rows in reading order: an exchange, then its follow-ups.

import { asRows, asString } from '../../lib/util.ts';

export interface Exchange extends Record<string, unknown> { key: string }

export interface Twig {
  row: Exchange;
  depth: number;
  /** Key of the exchange this one follows, undefined at the top level. */
  parent?: string;
  children: Twig[];
}

export interface Tree {
  roots: Twig[];
  byKey: Map<string, Twig>;
  /** Every exchange in reading order. */
  order: Twig[];
}

/** The rows with a unique key each. Rows that are already fine keep their identity. */
export function readExchanges(value: unknown): Exchange[] {
  const raw = asRows(value);
  const given = raw.map((r) => asString(r.key).trim());
  const taken = new Set([...given, ...raw.map((r) => asString(r.follows).trim())]);
  const used = new Set<string>();
  let n = 0;
  const fresh = () => {
    do n++; while (taken.has(`n${n}`));
    taken.add(`n${n}`);
    return `n${n}`;
  };
  return raw.map((r, i) => {
    const key = given[i] && !used.has(given[i]) ? given[i] : fresh();
    used.add(key);
    return (r.key === key ? r : { ...r, key }) as Exchange;
  });
}

/** A key no row has or refers to. */
export function nextKey(rows: Exchange[]): string {
  let max = 0;
  for (const r of rows) {
    for (const k of [r.key, asString(r.follows).trim()]) {
      const m = /^n(\d+)$/.exec(k);
      if (m) max = Math.max(max, Number(m[1]));
    }
  }
  return `n${max + 1}`;
}

export function buildTree(rows: Exchange[]): Tree {
  const byKey = new Map<string, Twig>(rows.map((row) => [row.key, { row, depth: 0, children: [] }]));
  const parentOf = new Map<string, string>();
  for (const r of rows) {
    const p = asString(r.follows).trim();
    if (p && p !== r.key && byKey.has(p)) parentOf.set(r.key, p);
  }
  // A loop has no beginning: the first of its rows becomes a top-level exchange.
  for (const r of rows) {
    const seen = new Set<string>();
    let cur = parentOf.get(r.key);
    while (cur && cur !== r.key && !seen.has(cur)) { seen.add(cur); cur = parentOf.get(cur); }
    if (cur === r.key) parentOf.delete(r.key);
  }
  const roots: Twig[] = [];
  for (const r of rows) {
    const twig = byKey.get(r.key) as Twig;
    twig.parent = parentOf.get(r.key);
    (twig.parent ? (byKey.get(twig.parent) as Twig).children : roots).push(twig);
  }
  const order: Twig[] = [];
  const walk = (t: Twig, depth: number) => { t.depth = depth; order.push(t); for (const c of t.children) walk(c, depth + 1); };
  for (const t of roots) walk(t, 0);
  return { roots, byKey, order };
}

/** The exchange and everything that follows from it. */
export function subtree(tree: Tree, key: string): Set<string> {
  const out = new Set<string>();
  const walk = (t: Twig) => { out.add(t.row.key); t.children.forEach(walk); };
  const top = tree.byKey.get(key);
  if (top) walk(top);
  return out;
}

/** May `key` follow `parent` (undefined = top level)? False when that would make a loop. */
export function canFollow(tree: Tree, key: string, parent: string | undefined): boolean {
  return tree.byKey.has(key) && (!parent || (tree.byKey.has(parent) && !subtree(tree, key).has(parent)));
}

export const siblingsOf = (tree: Tree, twig: Twig): Twig[] => (twig.parent ? tree.byKey.get(twig.parent)?.children ?? [] : tree.roots);

function withParent(row: Exchange, parent: string | undefined): Exchange {
  const next = { ...row };
  if (parent) next.follows = parent;
  else delete next.follows;
  return next;
}

export interface Spot { before?: string; after?: string }

/** Put a block of rows (top row first) under a parent: beside a given sibling, or last. */
function insertBlock(rest: Exchange[], block: Exchange[], parent: string | undefined, spot: Spot): Exchange[] {
  const placed = [withParent(block[0], parent), ...block.slice(1)];
  let at = rest.length;
  if (spot.before) at = rest.findIndex((r) => r.key === spot.before);
  else {
    const anchor = spot.after ?? parent;
    if (anchor) {
      const inside = subtree(buildTree(rest), anchor);
      at = rest.reduce((last, r, i) => (inside.has(r.key) ? i + 1 : last), 0);
    }
  }
  if (at < 0) at = rest.length;
  return [...rest.slice(0, at), ...placed, ...rest.slice(at)];
}

const inOrder = (rows: Exchange[]): Exchange[] => buildTree(rows).order.map((t) => t.row);

/** A new exchange under `parent`; null when the parent is gone. */
export function addExchange(rows: Exchange[], row: Exchange, parent: string | undefined, spot: Spot = {}): Exchange[] | null {
  const sorted = inOrder(rows);
  if (parent && !sorted.some((r) => r.key === parent)) return null;
  return insertBlock(sorted, [row], parent, spot);
}

/** Move an exchange with its follow-ups. Null when nothing would change or it would make a loop. */
export function moveExchange(rows: Exchange[], key: string, parent: string | undefined, spot: Spot = {}): Exchange[] | null {
  const tree = buildTree(rows);
  if (!canFollow(tree, key, parent) || spot.before === key || spot.after === key) return null;
  const moving = subtree(tree, key);
  const sorted = tree.order.map((t) => t.row);
  const next = insertBlock(sorted.filter((r) => !moving.has(r.key)), sorted.filter((r) => moving.has(r.key)), parent, spot);
  const same = tree.byKey.get(key)?.parent === parent && next.every((r, i) => r.key === sorted[i].key);
  return same ? null : next;
}

/** Make it a follow-up of the exchange just above it at the same level. */
export function indent(rows: Exchange[], key: string): Exchange[] | null {
  const tree = buildTree(rows);
  const twig = tree.byKey.get(key);
  if (!twig) return null;
  const level = siblingsOf(tree, twig);
  const above = level[level.indexOf(twig) - 1];
  return above ? moveExchange(rows, key, above.row.key) : null;
}

/** Put it one level up, right after the exchange it used to follow. */
export function outdent(rows: Exchange[], key: string): Exchange[] | null {
  const tree = buildTree(rows);
  const parent = tree.byKey.get(tree.byKey.get(key)?.parent ?? '');
  return parent ? moveExchange(rows, key, parent.parent, { after: parent.row.key }) : null;
}

/** Swap with the neighbour above (-1) or below (1) at the same level. */
export function shift(rows: Exchange[], key: string, step: 1 | -1): Exchange[] | null {
  const tree = buildTree(rows);
  const twig = tree.byKey.get(key);
  if (!twig) return null;
  const level = siblingsOf(tree, twig);
  const other = level[level.indexOf(twig) + step];
  return other ? moveExchange(rows, key, twig.parent, step < 0 ? { before: other.row.key } : { after: other.row.key }) : null;
}

/** Remove one exchange; its follow-ups move up to whatever it followed. */
export function removeExchange(rows: Exchange[], key: string): Exchange[] | null {
  const tree = buildTree(rows);
  const twig = tree.byKey.get(key);
  if (!twig) return null;
  const orphans = new Set(twig.children.map((c) => c.row.key));
  return tree.order.filter((t) => t !== twig).map((t) => (orphans.has(t.row.key) ? withParent(t.row, twig.parent) : t.row));
}

/** Undo of removeExchange: put the row back where it was and give it its follow-ups again. */
export function restoreExchange(rows: Exchange[], row: Exchange, was: { parent?: string; children: string[]; before?: string }): Exchange[] | null {
  if (rows.some((r) => r.key === row.key)) return null;
  const tree = buildTree(rows);
  const parent = was.parent && tree.byKey.has(was.parent) ? was.parent : undefined;
  const mine = was.children.filter((k) => tree.byKey.get(k)?.parent === was.parent);
  const next = mine[0] ?? was.before;
  const spot = next && tree.byKey.get(next)?.parent === parent ? { before: next } : {};
  const back = addExchange(rows, row, parent, spot);
  return back && inOrder(back.map((r) => (mine.includes(r.key) ? withParent(r, row.key) : r)));
}

/** Set one field of one exchange; empty values remove the field. Null when the exchange is gone. */
export function setField(rows: Exchange[], key: string, field: string, value: unknown): Exchange[] | null {
  if (!rows.some((r) => r.key === key)) return null;
  const empty = value === undefined || value === null || value === '' || value === false || (Array.isArray(value) && value.length === 0);
  return rows.map((r) => {
    if (r.key !== key) return r;
    const next = { ...r };
    if (empty) delete next[field];
    else next[field] = value;
    return next;
  });
}

// ───────────────────────── diagram layout ─────────────────────────

export interface Size { width: number; height: number }
export interface At { x: number; y: number }

/**
 * Left-to-right positions in rem. Every exchange gets a band of its own as tall as all its follow-ups,
 * so cards never overlap and siblings keep their order from top to bottom.
 */
export function layoutTree(tree: Tree, start: Size, sizeOf: (key: string) => Size, gap: { rank: number; row: number }): { start: At; at: Map<string, At> } {
  const at = new Map<string, At>();
  const heights = new Map<string, number>();
  const stackHeight = (list: Twig[]): number => list.reduce((sum, t) => sum + bandHeight(t), 0) + Math.max(0, list.length - 1) * gap.row;
  const bandHeight = (t: Twig): number => {
    let h = heights.get(t.row.key);
    if (h === undefined) heights.set(t.row.key, (h = Math.max(sizeOf(t.row.key).height, stackHeight(t.children))));
    return h;
  };
  const place = (list: Twig[], x: number, top: number) => {
    let y = top;
    for (const t of list) {
      const band = bandHeight(t);
      const size = sizeOf(t.row.key);
      at.set(t.row.key, { x, y: y + (band - size.height) / 2 });
      place(t.children, x + size.width + gap.rank, y + (band - stackHeight(t.children)) / 2);
      y += band + gap.row;
    }
  };
  const total = Math.max(start.height, stackHeight(tree.roots));
  place(tree.roots, start.width + gap.rank, (total - stackHeight(tree.roots)) / 2);
  return { start: { x: 0, y: (total - start.height) / 2 }, at };
}
