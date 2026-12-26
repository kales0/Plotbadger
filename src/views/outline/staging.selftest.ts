// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning src/views/outline/staging.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { buildIndex } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { looseEntries } from '../../story/loose.ts';
import { attachmentOf, canAttach, countChanges, looseKey, marksOf, moveOf, preview, replay, stage, tidy } from './staging.ts';
import type { Dragged, Move } from './staging.ts';
import { ALL, dropOnTab, NOWHERE, tabOfAct } from './tabs.ts';

const make = (type: CollectionKey, id: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name: id, ...fields });
const without = (index: BadgerIndex, ...ids: string[]): BadgerIndex => buildIndex([...index.byId.values()].filter((e) => !ids.includes(e.id)));
const patched = (index: BadgerIndex, patches: ReadonlyMap<string, Record<string, unknown>>): BadgerIndex => buildIndex([...index.byId.values()].map((e) => {
  const next = { ...e, ...patches.get(e.id) };
  for (const [k, v] of Object.entries(next)) if (v === null) delete (next as Record<string, unknown>)[k];
  return next as Entity;
}));
const listed = (index: BadgerIndex, act: string): string[] => (looseEntries(index).byAct.get(act) ?? []).map((e) => e.id);
const saved = (index: BadgerIndex, moves: Move[]): Record<string, unknown> => Object.fromEntries(replay(index, moves).patches);

const index = buildIndex([
  make('acts', 'act-1', { order: 1, looseOrder: ['item-c', 'item-gone'] }), make('acts', 'act-2', { order: 2 }), make('acts', 'act-3', { order: 3, looseOrder: 7 }),
  make('beats', 'beat-a', { act: 'act-1', order: 1, characters: ['char-on'] }), make('beats', 'beat-b', { act: 'act-1', order: 5 }), make('beats', 'beat-c', { act: 'act-2', order: 1 }),
  make('items', 'item-a', { acts: ['act-1'] }), make('items', 'item-b', { acts: ['act-1', 'act-1', 'act-2'] }), make('items', 'item-c', { acts: ['act-1', 'act-none'] }),
  make('cases', 'case-x'), make('clues', 'clue-x', { beat: 'beat-a' }), make('clues', 'clue-odd', { acts: { no: 1 } }), make('lore', 'lore-odd', { acts: ['act-none', 3, null] }),
  make('characters', 'char-on'), make('characters', 'char-off', { acts: 'act-2' }), make('themes', 'theme-x'), make('cinematics', 'cine-x'),
]);

// ───────────── what is loose, and where ─────────────

assert.deepEqual(listed(index, 'act-1'), ['item-c', 'item-a', 'item-b'], 'the act\'s order first, then by name');
assert.deepEqual(listed(index, 'act-2'), ['char-off', 'item-b'], 'a single id instead of a list is read as one');
assert.deepEqual(listed(index, 'act-3'), []);
assert.deepEqual(looseEntries(index).nowhere.map((e) => e.id), ['case-x', 'clue-odd', 'cine-x', 'lore-odd'], 'by kind; not themes, not what a beat involves');
assert.equal(looseEntries(index), looseEntries(index));
assert.deepEqual(index.broken.map((x) => x.to).sort(), ['act-none', 'act-none'], 'the order of a list is not a connection');

// ───────────── moving loose entries ─────────────

const put = (id: string, from: string | null, act: string | null, at: { before?: string; after?: string } = {}): Move => ({ kind: 'loose', id, from, to: { act, ...at } });

assert.deepEqual(saved(index, [put('item-a', 'act-1', 'act-3')]), { 'item-a': { acts: ['act-3'] } }, 'nothing about order is written when the order is right already');
assert.deepEqual(saved(index, [put('item-a', 'act-1', 'act-2', { before: 'char-off' })]), { 'item-a': { acts: ['act-2'] }, 'act-2': { looseOrder: ['item-a', 'char-off', 'item-b'] } });
assert.deepEqual(saved(index, [put('item-b', 'act-1', 'act-2')]), { 'item-b': { acts: ['act-2'] } }, 'already in the other act');
assert.deepEqual(saved(index, [put('case-x', null, 'act-1', { after: 'item-a' })]), { 'case-x': { acts: ['act-1'] }, 'act-1': { looseOrder: ['item-c', 'item-a', 'case-x', 'item-b'] } });
assert.deepEqual(saved(index, [put('item-b', 'act-1', 'act-1', { before: 'item-c' })]), { 'act-1': { looseOrder: ['item-b', 'item-c', 'item-a'] } });
assert.deepEqual(saved(index, [put('item-c', 'act-1', null)]), { 'item-c': { acts: null }, 'act-1': { looseOrder: ['item-gone'] } });
assert.deepEqual(saved(index, [put('item-b', 'act-2', null)]), { 'item-b': { acts: null } }, 'out of every act, not only the one it was dragged from');
assert.deepEqual(saved(index, [put('item-none', null, 'act-1'), put('item-a', 'act-1', 'act-none')]), {});

// ───────────── letting go over a tab ─────────────

const onTab = (item: Dragged, tab: string): Move[] => { const drop = dropOnTab(item, tab); return drop ? stage(index, [], moveOf(item, drop)) : []; };
const beatA: Dragged = { kind: 'beat', id: 'beat-a' };
assert.deepEqual(saved(index, onTab(beatA, tabOfAct('act-2'))), { 'beat-a': { act: 'act-2', order: 2 } }, 'the last beat of that act');
assert.deepEqual(onTab({ kind: 'loose', id: 'item-a', from: 'act-1' }, tabOfAct('act-2')), [put('item-a', 'act-1', 'act-2')]);
assert.deepEqual(listed(preview(replay(index, onTab({ kind: 'loose', id: 'case-x', from: null }, tabOfAct('act-1')))), 'act-1'), ['item-c', 'item-a', 'item-b', 'case-x'], 'at the end of its list');
assert.deepEqual(saved(index, onTab({ kind: 'loose', id: 'item-b', from: 'act-1' }, NOWHERE)), { 'item-b': { acts: null } }, 'out of every act');
assert.equal(dropOnTab(beatA, NOWHERE), null);
assert.equal(dropOnTab({ kind: 'loose', id: 'case-x', from: null }, NOWHERE), null, 'there already');
assert.equal(dropOnTab(beatA, ALL), null);
assert.deepEqual(onTab({ kind: 'beat', id: 'beat-b' }, tabOfAct('act-1')), [], 'the last beat already');

// ───────────── putting entries on beats ─────────────

const field = (type: CollectionKey): string | undefined => { const way = attachmentOf(type); return way && `${way.on}.${way.field.key}`; };
assert.deepEqual((['characters', 'locations', 'items', 'cases', 'clues', 'cinematics', 'puzzles', 'dialogues', 'secrets', 'events', 'scripts'] as const).map(field), [
  'beat.characters', 'beat.locations', 'beat.items', 'entry.opensIn', 'entry.beat', 'entry.beat', 'entry.beat', 'entry.beat', 'entry.revealBeat', 'entry.learnedIn', 'entry.beat',
]);
assert.deepEqual((['lore', 'factions', 'ideas', 'questions', 'beats', 'acts'] as const).map(field), Array(6).fill(undefined));
assert.equal(canAttach(index, 'char-off', 'beat-a'), true);
assert.equal(canAttach(index, 'char-on', 'beat-a'), false, 'there already');
assert.equal(canAttach(index, 'lore-odd', 'beat-a'), false);
assert.equal(canAttach(index, 'char-off', 'beat-none'), false);
const onBeat: Move = { kind: 'attach', id: 'char-off', beat: 'beat-a' };
assert.deepEqual(saved(index, [onBeat]), { 'beat-a': { characters: ['char-on', 'char-off'] } }, 'the acts stay as they are');
const opened = replay(index, [{ kind: 'attach', id: 'case-x', beat: 'beat-c' }]);
assert.deepEqual(Object.fromEntries(opened.patches), { 'case-x': { opensIn: 'beat-c' } });
assert.ok(!looseEntries(preview(opened)).nowhere.some((e) => e.id === 'case-x'));

// ───────────── the list of moves ─────────────

const stageAll = (...moves: Move[]): Move[] => moves.reduce<Move[]>((list, m) => stage(index, list, m), []);
const beatTo2: Move = { kind: 'beat', id: 'beat-b', spot: { act: 'act-2', parent: null, before: 'beat-c' } };
assert.deepEqual(saved(index, [beatTo2]), { 'beat-b': { act: 'act-2', order: 1 }, 'beat-c': { order: 2 } });
assert.deepEqual(stageAll({ kind: 'beat', id: 'beat-b', spot: { act: 'act-1', parent: null, after: 'beat-a' } }), [], 'dropped where it was, although the numbers have a gap');
assert.deepEqual(stageAll(beatTo2, { kind: 'beat', id: 'beat-b', spot: { act: 'act-1', parent: null } }), [], 'there and back');
assert.deepEqual(stageAll(put('item-a', 'act-1', 'act-2'), put('item-a', 'act-2', 'act-1', { before: 'item-b' })), []);
const both = stageAll(put('case-x', null, 'act-1'), beatTo2, put('case-x', 'act-1', 'act-3'), onBeat);
assert.equal(countChanges(both), 3);
assert.deepEqual(replay(index, both).patches.get('case-x'), { acts: ['act-3'] });
assert.ok(marksOf(both).loose.has(looseKey('act-3', 'case-x')));
assert.deepEqual([...marksOf(both).beats], ['beat-b']);
assert.deepEqual([...marksOf(both).attached], [['beat-a', ['char-off']]]);

// ───────────── the data changes in the meantime ─────────────

const fewer = replay(without(index, 'case-x', 'act-2'), both);
assert.deepEqual(fewer.moves, [onBeat], 'moves of a deleted entry, or into a deleted act, are dropped');
const renamed = patched(index, new Map([['beat-a', { characters: ['char-on', 'char-new'], summary: 'new' }]]));
assert.deepEqual(replay(renamed, both).patches.get('beat-a'), { characters: ['char-on', 'char-new', 'char-off'] }, 'an edit made meanwhile is kept');
assert.deepEqual(replay(without(index, 'item-c'), [put('item-a', 'act-1', 'act-1', { before: 'item-c' })]).moves.length, 1, 'a missing neighbour only means the end of the list');

// ───────────── after saving, and after half of it failed ─────────────

const { patches } = replay(index, both);
assert.equal(replay(patched(index, patches), both).patches.size, 0);
assert.deepEqual(tidy(patched(index, patches), both), []);
const half = patched(index, new Map([...patches].filter(([id]) => id !== 'beat-a')));
assert.deepEqual(tidy(half, both), [onBeat]);
assert.deepEqual(Object.fromEntries(replay(half, tidy(half, both)).patches), { 'beat-a': patches.get('beat-a') });

console.log('outline staging: all checks passed');
