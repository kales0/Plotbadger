// Reading and writing the exchanges of one conversation. Every write starts from the newest rows in
// the store, so two fields saving in the same moment never overwrite each other.

import { useEffect, useMemo, useRef, useState } from 'react';
import { FLASH_MS } from '../../entity/index.ts';
import { useFieldChanges } from '../../lib/changes.ts';
import type { SaveResult } from '../../lib/drafts.ts';
import { patchEntity, useBadger } from '../../lib/store.ts';
import { asString, isEmpty, plural, sameJson } from '../../lib/util.ts';
import { confirm, toast } from '../../ui/index.ts';
import type { FieldChange } from '../review/changed.ts';
import {
  addExchange, buildTree, indent, moveExchange, nextKey, outdent, readExchanges, removeExchange, restoreExchange, setField, shift, siblingsOf,
} from './tree.ts';
import type { Exchange, Spot, Tree, Twig } from './tree.ts';

/** The exchanges as a tree. Rows that did not change keep their identity between saves. */
export function useTree(value: unknown): Tree {
  const before = useRef(new Map<string, Exchange>());
  return useMemo(() => {
    const rows = readExchanges(value).map((r) => {
      const old = before.current.get(r.key);
      return old && sameJson(old, r) ? old : r;
    });
    before.current = new Map(rows.map((r) => [r.key, r]));
    return buildTree(rows);
  }, [value]);
}

const NONE: ReadonlySet<string> = new Set();

/** Keys of the exchanges someone else has just changed, for about two seconds. */
export function useChangedRows(id: string, tree: Tree): ReadonlySet<string> {
  const at = useBadger((s) => s.flashes[id]);
  const seen = useRef({ at, rows: tree.byKey });
  const [changed, setChanged] = useState(NONE);
  useEffect(() => {
    const was = seen.current;
    seen.current = { at, rows: tree.byKey };
    if (!at || at === was.at) return;
    const keys = tree.order.filter((t) => was.rows.get(t.row.key)?.row !== t.row).map((t) => t.row.key);
    if (keys.length) setChanged(new Set(keys));
  }, [at, tree]);
  useEffect(() => {
    if (!changed.size) return;
    const timer = setTimeout(() => setChanged(NONE), FLASH_MS);
    return () => clearTimeout(timer);
  }, [changed]);
  return changed;
}

/** How an exchange differs from what was last accepted, and in which of its parts. */
export interface RowChange { kind: 'new' | 'changed'; parts: string[] }
export interface RowChanges {
  rows: ReadonlyMap<string, RowChange>;
  /** How many exchanges are gone. */
  removed: number;
  /** The exchanges that are still there stand in another order. */
  moved: boolean;
  /** The change to the whole list, for putting it back. */
  change?: FieldChange;
}

const NO_ROWS: RowChanges = { rows: new Map(), removed: 0, moved: false };

/**
 * The exchanges that are new or different since the author last accepted, while the Changes switch is on.
 * Unlike the flash this stays until the change is accepted or put back. A new conversation has none: it is marked as a whole.
 */
export function useRowChanges(id: string, tree: Tree): RowChanges {
  const change = useFieldChanges(id).get('nodes');
  return useMemo(() => {
    if (!change) return NO_ROWS;
    const before = new Map(readExchanges(change.before.nodes).map((r) => [r.key, r]));
    const rows = new Map<string, RowChange>();
    for (const { row } of tree.order) {
      const old = before.get(row.key);
      if (!old) { rows.set(row.key, { kind: 'new', parts: [] }); continue; }
      // Nothing and "no" read the same, and the order of the keys in the file says nothing.
      const parts = [...new Set([...Object.keys(old), ...Object.keys(row)])].filter((k) => !(isEmpty(old[k]) && isEmpty(row[k])) && !sameJson(old[k], row[k]));
      if (parts.length) rows.set(row.key, { kind: 'changed', parts });
    }
    // Reading order then and now, of the exchanges that are in both.
    const kept = (order: Twig[], other: { has: (key: string) => boolean }) => order.map((t) => t.row.key).filter((k) => other.has(k)).join('\n');
    const moved = kept(buildTree([...before.values()]).order, tree.byKey) !== kept(tree.order, before);
    return { rows, removed: [...before.keys()].filter((k) => !tree.byKey.has(k)).length, moved, change };
  }, [change, tree]);
}

type Change = (rows: Exchange[]) => Exchange[] | null;

function write(id: string, change: Change): Promise<unknown> | undefined {
  const dialogue = useBadger.getState().entities[id];
  if (!dialogue) return undefined;
  const next = change(readExchanges(dialogue.nodes));
  if (!next || sameJson(next, dialogue.nodes)) return undefined;
  return patchEntity(id, { nodes: next.length ? next : null });
}

export interface ExchangeEdits {
  /** Save one field; undefined clears it. Returns the save so autosaving editors can react to a failure. */
  set: (key: string, field: string, value: unknown) => SaveResult;
  /** New exchange under `parent` (undefined = top level). */
  add: (parent: string | undefined, kind: string, spot?: Spot) => void;
  /** New exchange of the same kind right below, at the same level. */
  addBelow: (key: string) => void;
  /** False when it was refused or nothing changed. */
  move: (key: string, parent: string | undefined, spot?: Spot) => boolean;
  indent: (key: string) => void;
  outdent: (key: string) => void;
  shift: (key: string, step: 1 | -1) => void;
  /** Asks first when it has follow-ups; offers Undo unless quiet. Resolves true when it is gone. */
  remove: (key: string, quiet?: boolean) => Promise<boolean>;
}

/** Edits for one conversation. onAdded gets the key of every exchange created here. */
export function makeEdits(id: string, onAdded: (key: string) => void): ExchangeEdits {
  const apply = (change: Change): boolean => {
    const saving = write(id, change);
    saving?.catch(() => undefined); // the store has shown the error
    return !!saving;
  };
  const insert = (parent: string | undefined, kind: string, spot?: Spot) => {
    let key = '';
    if (apply((rows) => { key = nextKey(rows); return addExchange(rows, { key, kind }, parent, spot); })) onAdded(key);
  };
  const treeNow = () => buildTree(readExchanges(useBadger.getState().entities[id]?.nodes));
  return {
    set: (key, field, value) => write(id, (rows) => setField(rows, key, field, value)) as SaveResult,
    add: insert,
    addBelow: (key) => {
      const twig = treeNow().byKey.get(key);
      if (twig) insert(twig.parent, asString(twig.row.kind) || 'ask', { after: key });
    },
    move: (key, parent, spot) => apply((rows) => moveExchange(rows, key, parent, spot)),
    indent: (key) => { apply((rows) => indent(rows, key)); },
    outdent: (key) => { apply((rows) => outdent(rows, key)); },
    shift: (key, step) => { apply((rows) => shift(rows, key, step)); },
    remove: async (key, quiet) => {
      const count = treeNow().byKey.get(key)?.children.length ?? 0;
      if (count && !(await confirm({
        title: 'Delete this exchange?', confirmLabel: 'Delete', danger: true,
        message: `${plural(count, 'follow-up')} will move up a level.`,
      }))) return false;
      const tree = treeNow();
      const twig = tree.byKey.get(key);
      if (!twig) return false;
      const level = siblingsOf(tree, twig);
      const was = { parent: twig.parent, children: twig.children.map((c) => c.row.key), before: level[level.indexOf(twig) + 1]?.row.key };
      if (!apply((rows) => removeExchange(rows, key))) return false;
      if (!quiet) toast('Exchange deleted', {
        icon: 'Trash2', duration: 8000,
        action: { label: 'Undo', run: () => { apply((rows) => restoreExchange(rows, twig.row, was)); } },
      });
      return true;
    },
  };
}
