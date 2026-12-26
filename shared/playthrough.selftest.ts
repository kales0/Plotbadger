// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning shared/playthrough.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { CollectionKey, Entity } from './types.ts';
import { buildIndex } from './graph.ts';
import { simulatePlaythrough } from './playthrough.ts';
import type { Playthrough } from './playthrough.ts';

const make = (type: CollectionKey, id: string, name: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name, ...fields });
const run = (entities: Entity[], branch: string | null = null): Playthrough => simulatePlaythrough(buildIndex(entities), branch);
const step = (p: Playthrough, id: string) => { const s = p.beats.find((b) => b.beat.id === id); assert.ok(s, `no step for ${id}`); return s; };
const never = (p: Playthrough, id: string, exchange?: number) => p.never.find((f) => f.id === id && f.exchange === exchange);

const base: Entity[] = [
  make('acts', 'act-1', 'Act A', { order: 1 }),
  make('acts', 'act-2', 'Act B', { order: 2 }),
  make('beats', 'beat-1', 'Beat 1', { act: 'act-1', order: 1, opens: ['loc-b'] }),
  make('beats', 'beat-2', 'Beat 2', { act: 'act-1', order: 2, closes: ['loc-b'], requires: ['item-a', 'item-d'] }),
  make('beats', 'beat-3', 'Beat 3', { act: 'act-2', order: 1, opens: ['loc-d'], requires: ['puz-a', 'dlg-a', 'clue-c'], reveals: ['sec-a'] }),
  make('beats', 'beat-4', 'Beat 4', { act: 'act-2', order: 2 }),
  make('beats', 'beat-5', 'Beat 5', { act: 'act-2', order: 3, locations: ['loc-a', 'loc-e'] }),
  make('locations', 'loc-a', 'Place A', { openFromStart: true }),
  make('locations', 'loc-b', 'Place B'),
  make('locations', 'loc-c', 'Place C'),
  make('locations', 'loc-c1', 'Room C1', { parent: 'loc-c' }),
  make('locations', 'loc-d', 'Place D'),
  make('locations', 'loc-e', 'Place E'),
  make('locations', 'loc-e1', 'Room E1', { parent: 'loc-e' }),
  make('characters', 'char-p', 'Person P', { role: 'protagonist' }),
  make('characters', 'char-q', 'Person Q'),
  make('items', 'item-a', 'Item A', { role: 'key', location: 'loc-b' }),
  make('items', 'item-b', 'Item B', { role: 'key', location: 'loc-e' }),
  make('items', 'item-c', 'Item C', { role: 'flavor' }),
  make('items', 'item-d', 'Item D', { role: 'key', location: 'loc-d' }),
  make('items', 'item-e', 'Item E', { holder: 'char-p' }),
  make('items', 'item-f', 'Item F', { role: 'key', holder: 'char-q' }),
  make('items', 'item-g', 'Item G', { role: 'flavor', location: 'loc-a' }),
  make('puzzles', 'puz-a', 'Puzzle A', { location: 'loc-c1', requiresItems: ['item-a'], unlocks: ['clue-b'] }),
  make('puzzles', 'puz-b', 'Puzzle B', { beat: 'beat-1', requiresItems: ['item-b'] }),
  make('puzzles', 'puz-c', 'Puzzle C', { beat: 'beat-2', requiresItems: ['item-d'] }),
  make('clues', 'clue-a', 'Clue A', { beat: 'beat-1' }),
  make('clues', 'clue-b', 'Clue B'),
  make('clues', 'clue-c', 'Clue C', { derivedFrom: ['clue-a', 'clue-b'] }),
  make('clues', 'clue-d', 'Clue D', { via: 'item-d' }),
  make('clues', 'clue-e', 'Clue E'),
  make('secrets', 'sec-a', 'Secret A'),
  make('dialogues', 'dlg-a', 'Dialogue A', {
    character: 'char-q', location: 'loc-a', beat: 'beat-2', until: 'beat-3', nodes: [
      { key: 'n1', prompt: 'One' },
      { key: 'n2', follows: 'n1', prompt: 'Two', requires: ['item-a'], gives: ['loc-c'] },
      { key: 'n3', prompt: 'Three', requires: ['sec-a'] },
      { key: 'n4', prompt: 'Four', requires: ['item-b'] },
      { key: 'n5', follows: 'n4', prompt: 'Five' },
      { key: 'n6', follows: 'nope', prompt: 'Six' },
      { key: 'n7', prompt: 'Seven', requires: ['beat-4'] },
    ],
  }),
];

{
  const p = run(base);
  assert.equal(p.tracked, true);
  assert.deepEqual(p.beats.map((b) => b.beat.id), ['beat-1', 'beat-2', 'beat-3', 'beat-4', 'beat-5']);

  const one = step(p, 'beat-1');
  assert.deepEqual([...one.openLocations].sort(), ['loc-a', 'loc-b']);
  assert.deepEqual(one.newlyOpen, ['loc-b']);
  assert.deepEqual([...one.itemsNowObtainable].sort(), ['item-a', 'item-e']);
  assert.deepEqual(one.flavorNowObtainable, ['item-g']);
  assert.deepEqual(one.cluesNowObtainable, ['clue-a']);
  assert.deepEqual(one.availableDialogues, []);
  assert.deepEqual(one.puzzlesWaiting.map((x) => x.id), ['puz-b']);
  assert.match(one.puzzlesWaiting[0].reason, /^needs Item B, which is at Place E, which never opens$/);
  assert.equal(one.act, 'act-1');

  // Item A was fetched before Place B closed, so it still counts. Item D is not within reach yet.
  const two = step(p, 'beat-2');
  assert.deepEqual(two.newlyClosed, ['loc-b']);
  assert.deepEqual(two.blockers.map((b) => b.id), ['item-d']);
  assert.equal(two.blockers[0].reason, 'is at Place D, not open until Beat 3');
  assert.deepEqual(two.puzzlesWaiting.find((x) => x.id === 'puz-c')?.reason, 'needs Item D, which is at Place D, not open until Beat 3');
  // The exchange that needs Item A gives Place C, with the room inside it, where Puzzle A becomes solvable.
  assert.deepEqual([...two.newlyOpen].sort(), ['loc-c', 'loc-c1']);
  assert.ok(two.puzzlesNowSolvable.includes('puz-a'));
  assert.deepEqual([...two.cluesNowObtainable].sort(), ['clue-b', 'clue-c']);
  const talk = two.dialogues[0];
  assert.equal(talk.character, 'char-q');
  assert.deepEqual(talk.exchanges.map((x) => x.state), ['new', 'new', 'locked', 'locked', 'locked', 'locked', 'locked']);
  assert.equal(talk.exchanges[2].reason, 'needs Secret A, which comes out in Beat 3, later in the story');
  assert.equal(talk.exchanges[4].follows, 3);
  assert.deepEqual(talk.exchanges[3].needs.map((n) => n.id), ['item-b']);

  const three = step(p, 'beat-3');
  assert.deepEqual(three.blockers, []);
  assert.deepEqual(three.requirements.map((r) => r.met), [true, true, true]);
  assert.deepEqual(three.secretsRevealed, ['sec-a']);
  assert.equal(three.dialogues[0].exchanges[2].state, 'new');
  assert.ok(three.itemsNowObtainable.includes('item-d'));
  assert.deepEqual(three.cluesNowObtainable, ['clue-d']);
  assert.ok(three.puzzlesNowSolvable.includes('puz-c'));

  const four = step(p, 'beat-4');
  assert.deepEqual(four.availableDialogues, [], 'the dialogue ended with Beat 3');
  assert.equal(four.modelled, false);
  assert.equal(p.blockerCount, 1);
  assert.deepEqual(step(p, 'beat-5').closedScenes, ['loc-e']);

  assert.equal(never(p, 'item-b')?.reason, 'is at Place E, which never opens');
  assert.equal(never(p, 'item-f')?.reason, 'is held by Person Q, and no exchange gives it');
  assert.equal(never(p, 'item-c'), undefined, 'flavor items are never a finding');
  assert.equal(never(p, 'puz-b')?.kind, 'puzzle');
  assert.equal(never(p, 'clue-e')?.reason, 'has no place, item, beat or exchange it comes from');
  assert.equal(never(p, 'loc-e')?.reason, 'is never opened by a beat, an exchange or a puzzle');
  assert.equal(never(p, 'loc-e1')?.reason, 'is inside Place E, which never opens');
  assert.match(never(p, 'dlg-a', 3)?.reason ?? '', /^needs Item B, which is at Place E, which never opens; the conversation ends with Beat 3$/);
  assert.match(never(p, 'dlg-a', 4)?.reason ?? '', /^follows "Four", which needs Item B/);
  assert.match(never(p, 'dlg-a', 5)?.reason ?? '', /^follows "nope", which does not exist/);
  assert.match(never(p, 'dlg-a', 6)?.reason ?? '', /^needs Beat 4, which comes later in the story/);
  assert.deepEqual(p.obtained.get('item-a'), { index: 0, beat: 'beat-1', how: 'location', from: 'loc-b' });
  assert.deepEqual(p.obtained.get('clue-b'), { index: 1, beat: 'beat-2', how: 'puzzle', from: 'puz-a' });
}

// A place given by an exchange that needs something inside that very place stays shut.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 1 }),
    make('locations', 'loc-a', 'Place A', { openFromStart: true }),
    make('locations', 'loc-b', 'Place B'),
    make('items', 'item-a', 'Item A', { role: 'key', location: 'loc-b' }),
    make('dialogues', 'dlg-a', 'Dialogue A', { nodes: [{ key: 'n1', prompt: 'One', requires: ['item-a'], gives: ['loc-b'] }] }),
  ]);
  assert.deepEqual(step(p, 'beat-1').openLocations, ['loc-a']);
  assert.ok(never(p, 'item-a') && never(p, 'loc-b') && never(p, 'dlg-a', 0));
}

// Nothing opened or closed anywhere: every place counts as open, and no place is reported.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 1 }),
    make('locations', 'loc-a', 'Place A'),
    make('items', 'item-a', 'Item A', { role: 'key', location: 'loc-a' }),
  ]);
  assert.equal(p.tracked, false);
  assert.deepEqual(step(p, 'beat-1').openLocations, ['loc-a']);
  assert.deepEqual(step(p, 'beat-1').newlyOpen, []);
  assert.deepEqual(p.never, []);
}

// Moments, branches and cut entries.
{
  const all = [
    make('branches', 'br-a', 'Branch A'), make('branches', 'br-b', 'Branch B'),
    make('beats', 'beat-1', 'Beat 1', { order: 1 }),
    make('beats', 'beat-1a', 'Moment 1a', { order: 1, parent: 'beat-1' }),
    make('beats', 'beat-2', 'Beat 2', { order: 2, branches: ['br-b'] }),
    make('beats', 'beat-3', 'Beat 3', { order: 3, status: 'cut' }),
    make('dialogues', 'dlg-a', 'Dialogue A', { until: 'beat-1', nodes: [{ key: 'n1' }] }),
    make('clues', 'clue-a', 'Clue A', { beat: 'beat-2' }),
    make('clues', 'clue-b', 'Clue B', { beat: 'beat-3' }),
  ];
  const a = run(all, 'br-a');
  assert.deepEqual(a.beats.map((b) => b.beat.id), ['beat-1', 'beat-1a']);
  assert.deepEqual(step(a, 'beat-1a').availableDialogues, ['dlg-a'], 'a beat lasts through its moments');
  assert.equal(never(a, 'clue-a')?.reason, 'is available from Beat 2, which is in another branch');
  assert.equal(never(a, 'clue-b')?.reason, 'is available from Beat 3, which is cut');
  assert.equal(never(run(all, 'br-b'), 'clue-a'), undefined);
}

// Loops and rubbish must neither hang nor throw.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 'x', requires: ['puz-a', 'item-zzz', 7, null], opens: 'loc-a', parent: 'beat-2', closes: [{}] }),
    make('beats', 'beat-2', 'Beat 2', { parent: 'beat-1', act: 5 }),
    make('locations', 'loc-a', 'Place A', { parent: 'loc-b', openFromStart: 'yes' }),
    make('locations', 'loc-b', 'Place B', { parent: 'loc-a', openFromStart: true }),
    make('items', 'item-a', 'Item A', { role: 'key' }),
    make('puzzles', 'puz-a', 'Puzzle A', { requiresPuzzles: ['puz-b'], unlocks: 'item-a' }),
    make('puzzles', 'puz-b', 'Puzzle B', { requiresPuzzles: ['puz-a'], requiresItems: {} }),
    make('puzzles', 'puz-c', 'Puzzle C', { requiresItems: ['item-b'], unlocks: ['item-b'] }),
    make('items', 'item-b', 'Item B', { role: 'key' }),
    make('clues', 'clue-a', 'Clue A', { derivedFrom: ['clue-b'] }),
    make('clues', 'clue-b', 'Clue B', { derivedFrom: ['clue-a'] }),
    make('dialogues', 'dlg-a', 'Dialogue A', { nodes: [null, 'x', { key: 'a', follows: 'b' }, { key: 'b', follows: 'a' }] }),
    make('dialogues', 'dlg-b', 'Dialogue B', { nodes: 'none', beat: 'beat-404' }),
  ]);
  assert.equal(p.beats.length, 2);
  assert.deepEqual(p.beats[0].blockers.map((b) => b.id), ['puz-a', 'item-zzz']);
  assert.equal(p.beats[0].blockers[1].reason, 'does not exist');
  assert.match(never(p, 'item-b')?.reason ?? '', /^is unlocked by Puzzle C, which needs Item B first$/);
  assert.ok(never(p, 'puz-a') && never(p, 'clue-a') && never(p, 'dlg-a', 2) && never(p, 'dlg-a', 3));
}

assert.deepEqual(run([]).beats, []);
console.log('playthrough: all checks passed');
