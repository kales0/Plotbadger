// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning src/views/review/groups.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { ActivityEntry, CollectionKey, Entity } from '../../../shared/types.ts';
import { buildIndex } from '../../../shared/graph.ts';
import { collectionOfId } from '../../../shared/schema.ts';
import { burstRows, happened, summarise, tally } from '../activity/log.ts';
import type { LogRow } from '../activity/log.ts';
import { collectionParts, digest, groupByStory, groupQueue, inStoryOrder } from './groups.ts';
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

// ───────────── inside a session ─────────────

// One run of work, handed over newest first and in no order of the story.
const written = ['lore-none', 'char-second', 'beat-gone', 'beat-moment', 'unknown', 'beat-b', 'act-2', 'char-both', 'beat-c', 'fac-near', 'beat-loose', 'beat-a', 'act-1', 'beat-cut']
  .map((id, i) => change(id, at(10, 17, 30 - i)));
const read = ['act-1', 'act-2', 'beat-a', 'beat-b', 'beat-c', 'beat-moment', 'beat-cut', 'beat-loose', 'beat-gone', 'char-both', 'char-second', 'fac-near', 'lore-none', 'unknown'];
const inOrder = groupQueue(written, 'session', now, index);
assert.deepEqual(told(inOrder), [['Today 17:17 to 17:30', read]], 'acts, then beats as they are told, then the rest by collection');
assert.equal(inOrder[0].key, groupQueue(written, 'session', now)[0].key, 'the order inside does not change which session it is');
assert.deepEqual(told(groupQueue(written, 'session', now)), [['Today 17:17 to 17:30', written.map((x) => x.id)]], 'newest first without the story');
// Sessions stay newest first; only their rows are put in story order.
assert.deepEqual(told(groupQueue([change('beat-b', at(10, 17, 0)), change('beat-a', at(10, 16, 50)), change('beat-c', at(10, 9, 0)), change('act-1', at(10, 8, 50))], 'session', now, index)),
  [['Today 16:50 to 17:00', ['beat-a', 'beat-b']], ['Today 08:50 to 09:00', ['act-1', 'beat-c']]]);
// The same collection: by name, with numbers counted as numbers, and the id when the names are the same.
const named = (id: string, name: string): QueueItem => change(id, '', { name });
assert.deepEqual(inStoryOrder([named('char-c', 'Part 10'), named('char-b', 'part 9'), named('char-z', 'Part 10'), named('char-a', 'Zero')], index).map((x) => x.id), ['char-b', 'char-c', 'char-z', 'char-a']);
assert.deepEqual(inStoryOrder([change('beat-a', ''), change('act-1', '')], buildIndex([])).map((x) => x.id), ['act-1', 'beat-a'], 'nothing known about the story');

// A long session is read in parts; a short one is not split.
assert.deepEqual(collectionParts(inOrder[0].items).map((part) => [part.label, part.items.length]), [['', 14]]);
const long = inStoryOrder([...written, ...Array.from({ length: 7 }, (_, i) => change(`evt-${i}`, ''))], index);
assert.deepEqual(collectionParts(long).map((part) => [part.label, part.items.length]),
  [['Acts', 2], ['Beats', 7], ['Characters', 2], ['Factions', 1], ['Lore', 1], ['World timeline', 7], ['Other', 1]]);
assert.deepEqual(collectionParts(long).flatMap((part) => part.items), long, 'the parts hold the same rows in the same order');
assert.equal(collectionParts(long.slice(0, 20)).length, 1, 'twenty rows are still one list');

// ───────────── the other groupings, and what is inside ─────────────

assert.deepEqual(told(groupQueue([change('beat-a', at(10, 17, 30)), change('char-a', at(9, 9, 0), { by: 'agent' })], 'agent', now)), [['a', ['beat-a']], ['Agent', ['char-a']]]);
assert.deepEqual(told(groupQueue([change('beat-a', at(10, 17, 30)), change('zzz', at(9, 9, 0))], 'collection', now)), [['Beats', ['beat-a']], ['Other', ['zzz']]]);
assert.deepEqual(told(groupQueue([change('beat-a', at(10, 17, 30)), change('char-a', at(9, 9, 0))], 'time', now)), [['Last hour', ['beat-a']], ['Yesterday', ['char-a']]]);

const many = (n: number, prefix: string, kind: QueueItem['kind']): QueueItem[] => Array.from({ length: n }, (_, i) => change(`${prefix}-${i}`, '', { kind }));
assert.equal(digest([...many(2, 'beat', 'updated'), ...many(1, 'loc', 'deleted'), ...many(3, 'char', 'created')]), 'Added 3 characters. Changed 2 beats. Deleted 1 place.');
assert.equal(digest([...many(2, 'evt', 'created'), ...many(2, 'lore', 'updated'), ...many(1, 'term', 'updated'), ...many(2, 'insp', 'deleted'), ...many(3, 'zzz', 'deleted')]),
  'Added 2 events. Changed 2 lore facts and 1 term. Deleted 3 entries. And 2 more.');

// ───────────── the rows of a burst in the activity feed (activity/log.ts) ─────────────

// Listed newest first, as the log is: the entry id, what was done, the fields.
const burst = (...changes: [string, ActivityEntry['op'], string[]?][]): ActivityEntry[] =>
  changes.map(([id, op, fields], i) => ({ entryId: `h${i + 1}`, at: at(10, 12, 30 - i), by: 'agent:a', op, id, fields }));
const rows = (list: LogRow[]): string[] => list.map((r) => `${r.verb} ${r.a.id} [${r.fields.join(' ')}] ${r.a.entryId}-${r.first.entryId}`);

assert.deepEqual(rows(burstRows(burst(['loc-a', 'update', ['summary']], ['loc-a', 'update', ['summary']], ['beat-a', 'update', ['body']], ['loc-a', 'update', ['summary']]))),
  ['changed loc-a [summary] h1-h2', 'changed beat-a [body] h3-h3', 'changed loc-a [summary] h4-h4'], 'the same save twice in a row is one row');
assert.equal(burstRows(burst(['loc-a', 'update', ['summary']], ['loc-a', 'update', ['summary']], ['beat-a', 'update']))[0].key, 'h2', 'a row keeps its key while newer saves arrive');
assert.deepEqual(rows(burstRows(burst(['loc-a', 'update', ['body']], ['loc-b', 'update', ['body']], ['loc-a', 'update', ['summary']]))),
  ['changed loc-a [body] h1-h1', 'changed loc-b [body] h2-h2', 'changed loc-a [summary] h3-h3'], 'other entries and other fields stay apart');
// A burst about one entry is one row.
assert.deepEqual(rows(burstRows(burst(['loc-a', 'update', ['body']], ['loc-a', 'update', ['summary', 'body']]))), ['changed loc-a [body summary] h1-h2']);
assert.deepEqual(rows(burstRows(burst(['loc-a', 'update', ['body']], ['loc-a', 'update', ['summary']], ['loc-a', 'create']))), ['created loc-a [] h1-h3']);
assert.deepEqual(rows(burstRows(burst(['project', 'project', ['title']], ['project', 'project', ['title']]))), ['changed project [title] h1-h2']);
// Removed and brought back is not one change, and two new entries are two.
assert.deepEqual(rows(burstRows(burst(['loc-a', 'restore'], ['loc-a', 'delete']))), ['restored loc-a [] h1-h1', 'removed loc-a [] h2-h2']);
assert.deepEqual(rows(burstRows(burst(['loc-a', 'create'], ['loc-b', 'create']))), ['created loc-a [] h1-h1', 'created loc-b [] h2-h2']);
assert.deepEqual(burstRows([]), []);
// What the head of a burst says. About one entry: the steps oldest first, each once.
assert.deepEqual(happened(burstRows(burst(['loc-a', 'delete'], ['loc-a', 'update', ['body']], ['loc-a', 'update', ['summary']]))), ['changed', 'removed']);
assert.deepEqual(happened(burstRows(burst(['loc-a', 'restore'], ['loc-a', 'delete'], ['loc-a', 'update'], ['loc-a', 'create']))), ['created', 'changed', 'removed', 'restored']);
// About several: how many entries, counted once for each thing done to them.
const mixed = burst(['loc-a', 'update'], ['loc-a', 'update'], ['loc-b', 'create'], ['project', 'project'], ['loc-c', 'delete']);
assert.deepEqual(tally(mixed), { verbs: [{ verb: 'created', n: 1 }, { verb: 'changed', n: 1 }, { verb: 'removed', n: 1 }], project: true });
assert.equal(summarise(mixed), 'created 1 entry, changed 1, removed 1, changed the project bible');

console.log('review groups: all checks passed');
