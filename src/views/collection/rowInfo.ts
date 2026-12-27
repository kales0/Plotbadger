// What a row shows about an entry's connections, worked out once per index change for the whole page.

import type { CollectionKey } from '../../../shared/types.ts';
import { COLLECTIONS } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { visibleBeats } from '../../story/appearances.ts';

export interface RowInfo {
  /** Connected entries by collection, in the order of the navigation. */
  links: { type: CollectionKey; ids: string[] }[];
  total: number;
  beats: string[];
  /**
   * Entries this one names in a single field of its own and is connected to in no other way: their id -> that field.
   * A row that shows the field as chips has said all there is to say about them.
   */
  sole: Record<string, string>;
  sig: string;
}

const NAV_ORDER = new Map(COLLECTIONS.map((c, i) => [c.key, i]));

/** Entries connected in either direction that are live in this branch. An entry's own branches are not counted. */
export function connectedIds(id: string, index: BadgerIndex, branch: string | null): Set<string> {
  const ids = new Set<string>();
  const add = (other: string) => {
    const e = index.byId.get(other);
    if (e && e.status !== 'cut' && inBranch(e, branch, index)) ids.add(other);
  };
  for (const e of index.out.get(id) ?? []) if (e.field !== 'branches') add(e.to);
  for (const e of index.in.get(id) ?? []) add(e.from);
  return ids;
}

/** Reuses the object from `before` when nothing changed, so memoised rows stay as they are. */
export function rowInfo(ids: string[], index: BadgerIndex, branch: string | null, before: Map<string, RowInfo>): Map<string, RowInfo> {
  const next = new Map<string, RowInfo>();
  for (const id of ids) {
    const linked = connectedIds(id, index, branch);
    const byType = new Map<CollectionKey, string[]>();
    for (const other of linked) {
      const type = index.byId.get(other)?.type;
      // Every beat is in an act; saying so on each row says nothing.
      if (!type || (type === 'acts' && index.byId.get(id)?.type === 'beats')) continue;
      const ids = byType.get(type);
      if (ids) ids.push(other); else byType.set(type, [other]);
    }
    const links = [...byType].map(([type, ids]) => ({ type, ids })).sort((a, b) => (NAV_ORDER.get(a.type) ?? 99) - (NAV_ORDER.get(b.type) ?? 99));
    const beats = visibleBeats(id, index, branch);
    // The one field that names each entry; null once a second field or a free link names it too.
    const named = new Map<string, string | null>();
    for (const edge of index.out.get(id) ?? []) {
      if (edge.field === 'branches' || edge.via === 'mention' || !linked.has(edge.to)) continue;
      const key = edge.via === 'field' ? edge.field ?? null : null;
      const had = named.get(edge.to);
      named.set(edge.to, had === undefined || had === key ? key : null);
    }
    const pointsBack = new Set((index.in.get(id) ?? []).map((edge) => edge.from));
    const sole: Record<string, string> = {};
    for (const [other, key] of named) if (key && !pointsBack.has(other)) sole[other] = key;
    const sig = JSON.stringify([links, beats, sole]);
    const old = before.get(id);
    next.set(id, old?.sig === sig ? old : { links, total: linked.size, beats, sole, sig });
  }
  return next;
}
