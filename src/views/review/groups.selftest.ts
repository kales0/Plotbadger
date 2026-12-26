// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning src/views/review/groups.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { buildIndex } from '../../../shared/graph.ts';
import { collectionOfId } from '../../../shared/schema.ts';
import { digest, groupByStory, groupQueue } from './groups.ts';
import type { QueueGroup } from './groups.ts';
import type { QueueItem } from './queue.ts';

// The story focus lives next to browser code, which looks at the address as it loads.
Object.assign(globalThis, { location: { hash: '' }, window: globalThis, addEventListener: () => undefined, localStorage: { getItem: () => null } });
const { storyFocus } = await import('../../lib/focus.ts');

const change = (id: string, at: string, rest: Partial<QueueItem> = {}): QueueItem =>
  ({ id, kind: 'updated', type: collectionOfId(id)?.key, name: id, by: 'agent:a', at, gist: '', ...rest });
const told = (groups: QueueGroup[]): [string, string[]][] => groups.map((g) => [g.label, g.items.map((x) => x.id)]);

// ───────────── sessions ─────────────

const now = new Date(2030, 4, 10, 18, 0).getTime();
const at = (day: number, hour: number, minute: number): string => new Date(2030, 4, day, hour, minute).toISOString();
const sessions = groupQueue([
  change('beat-6', at(10, 17, 0), { by: 'agent:b' }),
  change('beat-5', at(10, 14, 40)),
  change('beat-4', at(10, 14, 20), { task: 'Rework the ending' }),
  change('beat-3', at(10, 14, 10)),                                   // exactly 30 minutes before beat-5: same run
  change('beat-2', at(10, 13, 39)),                                   // 31 minutes before beat-3: another run
  change('beat-1', at(9, 9, 0), { task: 'Rework the ending' }),       // the same task, a day earlier
  change('beat-0', at(9, 9, 0), { task: 'Rework the ending', by: 'agent:b' }),
  change('beat-y', at(2, 9, 0)),
  change('beat-x', 'no date'),
  change('beat-z', ''),
], 'session', now);
assert.deepEqual(told(sessions).filter(([label]) => !label.includes('May')), [
  ['Today 17:00', ['beat-6']],
  ['Today 14:10 to 14:40', ['beat-5', 'beat-3']],
  ['Rework the ending', ['beat-4', 'beat-1']],
  ['Today 13:39', ['beat-2']],
  ['Rework the ending', ['beat-0']],
  ['Undated', ['beat-x', 'beat-z']],
]);
assert.match(sessions[5].label, /2 May 09:00$/);
assert.deepEqual(sessions.map((g) => g.by), ['agent:b', 'agent:a', 'agent:a', 'agent:a', 'agent:b', 'agent:a', 'agent:a']);
assert.equal(new Set(sessions.map((g) => g.key)).size, sessions.length);
const later = groupQueue([change('beat-7', at(10, 14, 50)), change('beat-5', at(10, 14, 40)), change('beat-3', at(10, 14, 10))], 'session', now);
assert.equal(later[0].key, sessions[1].key, 'a run keeps its key while new changes arrive');
const midnight = groupQueue([change('beat-2', at(10, 0, 10)), change('beat-1', at(9, 23, 50))], 'session', now);
assert.equal(midnight[0].label, 'Yesterday 23:50 to Today 00:10');

// ───────────── story parts ─────────────

const make = (type: CollectionKey, id: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name: id, ...fields });
const index = buildIndex([
  make('acts', 'act-2', { name: 'Second', order: 2 }), make('acts', 'act-1', { name: 'First', order: 1 }),
  make('beats', 'beat-a', { act: 'act-1', order: 1, characters: ['char-both'] }),
  make('beats', 'beat-b', { act: 'act-1', order: 2, characters: ['char-late'] }),
  make('beats', 'beat-c', { act: 'act-2', order: 1, characters: ['char-both', 'char-second'] }),
  make('beats', 'beat-moment', { parent: 'beat-c', order: 1 }),
  make('beats', 'beat-cut', { act: 'act-2', status: 'cut' }),
  make('beats', 'beat-loose'),
  make('characters', 'char-both'), make('characters', 'char-late'), make('characters', 'char-second', { faction: 'fac-near' }),
  make('factions', 'fac-near'), make('lore', 'lore-near', { links: [{ to: 'char-second', rel: 'explains' }] }),
  make('lore', 'lore-none'), make('branches', 'br-none'), make('branches', 'br-fork', { forkBeat: 'beat-c' }),
]);
const gone: Record<string, unknown> = {
  'beat-gone': make('beats', 'beat-gone', { act: 'act-2' }),
  'dlg-gone': make('dialogues', 'dlg-gone', { beat: 'beat-gone' }),
  'dlg-first': make('dialogues', 'dlg-first', { beat: 'beat-b' }),
  'char-gone': make('characters', 'char-gone'),
  'item-odd': { id: 'item-odd', type: 'items', name: 4, act: {}, links: 'x', usedIn: 7 },
  'idea-null': null,
};
const ids = [
  'lore-none', 'char-late', 'beat-b', 'beat-a', 'char-both', 'act-1', 'dlg-first', 'lore-near', 'beat-moment', 'char-second', 'fac-near', 'act-2',
  'beat-cut', 'beat-loose', 'br-none', 'br-fork', ...['beat-gone', 'dlg-gone', 'char-gone', 'item-odd', 'idea-null', 'unknown'],
];
const story = groupByStory(ids.map((id) => change(id, '')), index, null, (id) => gone[id] as Entity | null | undefined, (id) => storyFocus({ kind: 'act', id }, index, null));
assert.deepEqual(told(story), [
  ['First', ['act-1', 'beat-a', 'char-both', 'char-late', 'beat-b', 'dlg-first']],
  ['Second', ['act-2', 'char-second', 'fac-near', 'br-fork', 'beat-moment', 'lore-near', 'beat-cut', 'beat-gone', 'dlg-gone']],
  ['Not tied to an act', ['lore-none', 'beat-loose', 'br-none', 'char-gone', 'item-odd', 'idea-null', 'unknown']],
]);
const empty = buildIndex([]);
assert.deepEqual(told(groupByStory([change('beat-a', '')], empty, null, () => null, (id) => storyFocus({ kind: 'act', id }, empty, null))), [['Not tied to an act', ['beat-a']]]);

// ───────────── the other groupings, and what is inside ─────────────

assert.deepEqual(told(groupQueue([change('beat-a', at(10, 17, 30)), change('char-a', at(9, 9, 0), { by: 'agent' })], 'agent', now)), [['a', ['beat-a']], ['Agent', ['char-a']]]);
assert.deepEqual(told(groupQueue([change('beat-a', at(10, 17, 30)), change('zzz', at(9, 9, 0))], 'collection', now)), [['Beats', ['beat-a']], ['Other', ['zzz']]]);
assert.deepEqual(told(groupQueue([change('beat-a', at(10, 17, 30)), change('char-a', at(9, 9, 0))], 'time', now)), [['Last hour', ['beat-a']], ['Yesterday', ['char-a']]]);

const many = (n: number, prefix: string, kind: QueueItem['kind']): QueueItem[] => Array.from({ length: n }, (_, i) => change(`${prefix}-${i}`, '', { kind }));
assert.equal(digest([...many(2, 'beat', 'updated'), ...many(1, 'loc', 'deleted'), ...many(3, 'char', 'created')]), '3 new characters, 2 beats changed, 1 location deleted');
assert.equal(digest([...many(2, 'evt', 'created'), ...many(2, 'lore', 'updated'), ...many(1, 'term', 'updated'), ...many(2, 'insp', 'deleted'), ...many(3, 'zzz', 'deleted')]),
  '2 new events, 2 lore facts changed, 1 term changed, 3 entries deleted and 2 more');

console.log('review groups: all checks passed');
