// What a row shows about an entry's connections, worked out once per index change for the whole page.

import type { CollectionKey } from '../../../shared/types.ts';
import { COLLECTIONS } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { visibleBeats } from '../../story/appearances.ts';

export interface RowInfo {
  /** Connected entries counted by collection, in the order of the navigation. */
  links: { type: CollectionKey; count: number }[];
  total: number;
  beats: string[];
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
    const counts = new Map<CollectionKey, number>();
    for (const other of linked) {
      const type = index.byId.get(other)?.type;
      // Every beat is in an act; saying so on each row says nothing.
      if (type && !(type === 'acts' && index.byId.get(id)?.type === 'beats')) counts.set(type, (counts.get(type) ?? 0) + 1);
    }
    const links = [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => (NAV_ORDER.get(a.type) ?? 99) - (NAV_ORDER.get(b.type) ?? 99));
    const beats = visibleBeats(id, index, branch);
    const sig = JSON.stringify([links, beats]);
    const old = before.get(id);
    next.set(id, old?.sig === sig ? old : { links, total: linked.size, beats, sig });
  }
  return next;
}
