// Which entries carry a change nobody has accepted yet, which of their fields it touches, and how a field is set
// against what it said before. Pure functions; every page works from these while the Changes switch is on.

import type { CollectionKey, Entity, Hue, ReviewMark } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, collectionOfId } from '../../../shared/schema.ts';
import { isRecord } from '../../../shared/validate.ts';
import { asStrings, isEmpty } from '../../lib/util.ts';
import { changedParts, labelOf } from './fields.ts';
import type { Part } from './fields.ts';

export const KINDS: { value: ReviewMark['kind']; label: string; hue: Hue }[] = [
  // "Added", not "New": a collection may have a state of its own called New, and the two would read alike.
  { value: 'created', label: 'Added', hue: 'mint' },
  { value: 'updated', label: 'Changed', hue: 'sky' },
  { value: 'deleted', label: 'Removed', hue: 'coral' },
];

// ───────────── entries ─────────────

export interface Marks {
  /** New and changed entries. */
  live: ReadonlyMap<string, 'created' | 'updated'>;
  /** How many entries of a collection were deleted. */
  deleted: ReadonlyMap<CollectionKey | undefined, number>;
  /** All of them, deleted ones included. */
  total: number;
}

const read = new WeakMap<object, Marks>();

/** The marks sorted out once for each answer from the server, and shared by everything on the page. */
export function readMarks(review: Record<string, ReviewMark>): Marks {
  let marks = read.get(review);
  if (!marks) {
    const live = new Map<string, 'created' | 'updated'>();
    const deleted = new Map<CollectionKey | undefined, number>();
    for (const [id, mark] of Object.entries(review)) {
      if (!isRecord(mark)) continue;
      if (mark.kind === 'deleted') {
        const was = isRecord(mark.baseline) ? mark.baseline.type as CollectionKey : undefined;
        const type = was && Object.hasOwn(COLLECTION_BY_KEY, was) ? was : collectionOfId(id)?.key;
        deleted.set(type, (deleted.get(type) ?? 0) + 1);
      } else live.set(id, mark.kind === 'created' ? 'created' : 'updated');
    }
    read.set(review, (marks = { live, deleted, total: live.size + [...deleted.values()].reduce((a, b) => a + b, 0) }));
  }
  return marks;
}

/** What "Accept these" accepts: the entries listed on a page that still have a mark, each once. Deleted ones are never listed. */
export const acceptable = (listed: Iterable<string>, marks: Marks): string[] => [...new Set(listed)].filter((id) => marks.live.has(id));

export const deletedCount = (types: readonly CollectionKey[], marks: Marks): number => types.reduce((n, type) => n + (marks.deleted.get(type) ?? 0), 0);

// ───────────── fields ─────────────

export type ChangeOp = 'added' | 'changed' | 'removed';

export interface FieldChange {
  /** Top-level key of the entry. */
  key: string;
  label: string;
  op: ChangeOp;
  /** What differs in it. The reasoning has two parts, everything else one. */
  parts: Part[];
  /** The entry before the first change that is not accepted. */
  before: Entity;
}

const NO_CHANGES: ReadonlyMap<string, FieldChange> = new Map();
const known = new WeakMap<object, { now: Entity; changes: ReadonlyMap<string, FieldChange> }>();

const keyOf = (part: Part): string => (part.key.startsWith('rationale.') ? 'rationale' : part.key);

function compare(mark: ReviewMark, now: Entity): ReadonlyMap<string, FieldChange> {
  const { baseline } = mark;
  // Of a new entry every field is new: that is said once, on the entry.
  if (mark.kind === 'created' || mark.kind === 'deleted' || !isRecord(baseline)) return NO_CHANGES;
  const before = baseline as Entity;
  const changes = new Map<string, FieldChange>();
  for (const part of changedParts(now.type, before, now, asStrings(mark.fields))) {
    const key = keyOf(part);
    const found = changes.get(key);
    if (found) { found.parts.push(part); continue; }
    const [none, gone] = [isEmpty(before[key]), isEmpty(now[key])];
    // "No" and nothing at all look the same on the page.
    if (none && gone) continue;
    changes.set(key, { key, label: labelOf(now.type, key), op: none ? 'added' : gone ? 'removed' : 'changed', parts: [part], before });
  }
  return changes.size ? changes : NO_CHANGES;
}

/** The fields that differ from what was last accepted, by key and in reading order. Worked out once for each version of the entry. */
export function fieldChanges(mark: unknown, now: Entity | undefined): ReadonlyMap<string, FieldChange> {
  if (!isRecord(mark) || !now) return NO_CHANGES;
  const last = known.get(mark);
  if (last?.now === now) return last.changes;
  const changes = compare(mark as unknown as ReviewMark, now);
  known.set(mark, { now, changes });
  return changes;
}

/**
 * How one part of a field is set against what it was.
 * diff: the text with its words marked · items: line by line · images: the pictures that are gone ·
 * was: the old value after the new one · gone: the old value struck through · none: there is nothing to show
 */
export type Look = 'diff' | 'items' | 'images' | 'was' | 'gone' | 'none';

export function lookOf({ def, read: value }: Part, before: Entity, now: Entity): Look {
  const [a, b] = [value(before), value(now)];
  if (def.key === 'pos' || isEmpty(a)) return 'none';
  if (isEmpty(b)) return 'gone';
  if (def.key === 'images') return 'images';
  const lines = def.type === 'list' || def.type === 'objects';
  if (lines && Array.isArray(a) && Array.isArray(b)) return 'items';
  return lines || def.type === 'text' || def.type === 'longtext' ? 'diff' : 'was';
}

/** Text of its own, which is shown with its words marked instead of beside the old one. */
export const isRewritten = (change: FieldChange, now: Entity): boolean => change.parts.every((p) => lookOf(p, change.before, now) === 'diff');
