// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning src/views/review/changed.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { CollectionKey, Entity, ReviewMark } from '../../../shared/types.ts';
import { buildIndex } from '../../../shared/graph.ts';
import { acceptable, deletedCount, fieldChanges, isRewritten, lookOf, readMarks } from './changed.ts';

// The focus lives next to browser code, which looks at the address as it loads.
Object.assign(globalThis, { location: { hash: '' }, window: globalThis, addEventListener: () => undefined, localStorage: { getItem: () => null } });
const { litBeats, viewFocus } = await import('../../lib/focus.ts');

const make = (type: CollectionKey, id: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name: id, ...fields });
const mark = (id: string, kind: ReviewMark['kind'], rest: Record<string, unknown> = {}): ReviewMark =>
  ({ id, kind, by: 'agent:a', at: '2030-01-01T00:00:00.000Z', fields: [], baseline: null, ...rest });
const review = (marks: Record<string, unknown>) => marks as Record<string, ReviewMark>;

// ───────────── entries ─────────────

const odd = review({
  'beat-new': mark('beat-new', 'created'),
  'beat-old': mark('beat-old', 'updated'),
  'beat-gone': mark('beat-gone', 'deleted', { baseline: make('beats', 'beat-gone') }),
  'loc-gone': mark('loc-gone', 'deleted'),                                   // the id says what it was
  'char-gone': mark('char-gone', 'deleted', { baseline: { type: 'nonsense' } }),
  'what-gone': mark('what-gone', 'deleted', { baseline: 'x' }),
  'item-bare': {},
  'item-null': null,
  'item-text': 'x',
});
const marks = readMarks(odd);
assert.deepEqual([...marks.live], [['beat-new', 'created'], ['beat-old', 'updated'], ['item-bare', 'updated']]);
assert.equal(marks.total, 7);
assert.equal(readMarks(odd), marks, 'worked out once');
assert.equal(deletedCount(['beats'], marks), 1);
assert.equal(deletedCount(['acts', 'beats', 'locations', 'characters'], marks), 3);
assert.equal(deletedCount(['lore'], marks), 0);

// "Accept these": what is listed and still has a mark, once each, and never what is not listed or is gone.
assert.deepEqual(acceptable(['beat-old', 'lore-plain', 'beat-old', 'beat-gone', 'beat-new'], marks), ['beat-old', 'beat-new']);
assert.deepEqual(acceptable([], marks), []);

// ───────────── fields ─────────────

const before = make('beats', 'beat-a', {
  summary: 'The first words', status: 'seed', order: 1, weight: 'minor', tags: ['one'], locations: ['loc-a'],
  body: 'Going away', extra: 'kept', rationale: { seed: 'Because', chain: [{ kind: 'because', text: 'x' }] },
  images: [{ src: 'media/a.png' }], pos: { x: 1, y: 1 }, updatedAt: 'a',
});
const now = make('beats', 'beat-a', {
  summary: 'The other words', status: 'solid', order: 2, weight: 'minor', tags: ['one', 'two'], locations: ['loc-a'],
  characters: ['char-a'], extra: 'changed', rationale: { seed: 'Because', chain: [{ kind: 'because', text: 'y' }] },
  images: [{ src: 'media/b.png' }], pos: { x: 2, y: 1 }, updatedAt: 'b',
});
const fields = ['summary', 'status', 'order', 'tags', 'characters', 'body', 'extra', 'rationale', 'images', 'pos', 'weight', 'updatedAt'];
const updated = mark('beat-a', 'updated', { baseline: before, fields });
const changes = fieldChanges(updated, now);
assert.deepEqual(Object.fromEntries([...changes].map(([k, c]) => [k, c.op])), {
  summary: 'changed', status: 'changed', order: 'changed', tags: 'changed', characters: 'added', body: 'removed',
  extra: 'changed', rationale: 'changed', images: 'changed', pos: 'changed',
});
assert.deepEqual(Object.fromEntries([...changes].map(([k, c]) => [k, c.parts.map((p) => lookOf(p, c.before, now)).join()])), {
  summary: 'diff', status: 'was', order: 'was', tags: 'was', characters: 'none', body: 'gone',
  extra: 'diff', rationale: 'items', images: 'images', pos: 'none',
});
assert.equal(isRewritten(changes.get('summary')!, now), true);
assert.equal(isRewritten(changes.get('rationale')!, now), false);
assert.equal(changes.get('status')?.label, 'Status');
assert.equal(fieldChanges(updated, now), changes, 'worked out once for a version of the entry');
assert.equal(fieldChanges(updated, { ...now, summary: 'The first words' }).has('summary'), false, 'put back by hand');

// Only what the mark names, unless it names nothing.
assert.deepEqual([...fieldChanges(mark('beat-a', 'updated', { baseline: before, fields: ['summary'] }), now).keys()], ['summary']);
assert.ok(fieldChanges({ kind: 'updated', baseline: before }, now).has('order'));
// "No" and not set are the same to a reader.
assert.equal(fieldChanges(mark('loc-a', 'updated', { baseline: make('locations', 'loc-a', { openFromStart: false }) }), make('locations', 'loc-a')).size, 0);
// The wrong kind of value is compared as text.
const wrong = make('beats', 'beat-a', { tags: 'one', order: 'first', links: 7 });
for (const c of fieldChanges(mark('beat-a', 'updated', { baseline: wrong }), now).values()) for (const p of c.parts) lookOf(p, c.before, now);
// Nothing to compare: a new entry, a deleted one, a mark without a baseline, no mark, no entry.
for (const [m, e] of [[mark('beat-a', 'created', { baseline: before }), now], [mark('beat-a', 'updated'), now], [mark('beat-a', 'updated', { baseline: 'x' }), now],
  [undefined, now], ['x', now], [updated, undefined]] as const) assert.equal(fieldChanges(m, e).size, 0);

// ───────────── together with the story focus ─────────────

const index = buildIndex([
  make('acts', 'act-1', { order: 1 }), make('acts', 'act-2', { order: 2 }),
  make('beats', 'beat-1', { act: 'act-1', order: 1 }), make('beats', 'beat-2', { act: 'act-1', order: 2 }), make('beats', 'beat-3', { act: 'act-2', order: 1 }),
  make('beats', 'beat-in', { parent: 'beat-2', order: 1 }), make('lore', 'lore-a'), make('lore', 'lore-b'),
]);
const some = review({ 'beat-in': mark('beat-in', 'updated'), 'beat-3': mark('beat-3', 'created'), 'lore-b': mark('lore-b', 'updated'), 'lore-gone': mark('lore-gone', 'updated') });
const off = viewFocus(null, false, index, null, some);
assert.equal(off.active, false);
const all = viewFocus(null, true, index, null, some);
assert.deepEqual(['beat-1', 'beat-2', 'beat-in', 'beat-3', 'lore-a', 'lore-b', 'act-2'].map(all.level), ['out', 'near', 'in', 'in', 'out', 'in', 'near'], 'no act changed, so acts are not faded and not counted');
assert.deepEqual(all.sort([{ id: 'lore-a' }, { id: 'lore-b' }]).map((x) => x.id), ['lore-b', 'lore-a']);
assert.deepEqual([all.rest, all.tell(3)], ['Not changed', '3 changed']);
assert.deepEqual(litBeats(all), ['beat-in', 'beat-3']);
assert.equal(viewFocus(null, true, index, null, some), all, 'the same object until something changes');
// Both on: an entry has to be in both.
const both = viewFocus({ kind: 'act', id: 'act-1' }, true, index, null, some);
assert.deepEqual(['beat-1', 'beat-2', 'beat-in', 'beat-3', 'lore-b'].map(both.level), ['out', 'near', 'in', 'out', 'out']);
assert.deepEqual([both.label, both.tell(1)], ['act-1', '1 changed in act-1']);
// Everything accepted, or changed only where nothing is left: the pages are as they were.
assert.equal(viewFocus(null, true, index, null, review({})), off);
assert.equal(viewFocus(null, true, index, null, review({ 'lore-gone': mark('lore-gone', 'updated') })), off);
assert.equal(litBeats(viewFocus(null, true, index, null, review({ 'lore-a': mark('lore-a', 'updated') }))), undefined);

console.log('changes in place: all checks passed');
