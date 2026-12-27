// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning shared/playthrough.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { CollectionKey, Entity } from './types.ts';
import { buildIndex } from './graph.ts';
import { locationAccess } from './access.ts';
import { simulatePlaythrough } from './playthrough.ts';
import type { Playthrough } from './playthrough.ts';

const make = (type: CollectionKey, id: string, name: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name, ...fields });
const run = (entities: Entity[], branch: string | null = null): Playthrough => simulatePlaythrough(buildIndex(entities), branch);
const step = (p: Playthrough, id: string) => { const s = p.beats.find((b) => b.beat.id === id); assert.ok(s, `no step for ${id}`); return s; };
const never = (p: Playthrough, id: string, exchange?: number) => p.never.find((f) => f.id === id && f.exchange === exchange);
const sorted = (list: Iterable<string>): string[] => [...list].sort();

// Six beats, each with its own places. Beat 1 has a moment without places of its own, and Beat 4 has no place at all.
const base: Entity[] = [
  make('acts', 'act-1', 'Act A', { order: 1 }),
  make('acts', 'act-2', 'Act B', { order: 2 }),
  make('beats', 'beat-1', 'Beat 1', { act: 'act-1', order: 1, locations: ['loc-a', 'loc-b', 'loc-h'] }),
  make('beats', 'beat-1a', 'Moment 1a', { parent: 'beat-1', order: 1 }),
  make('beats', 'beat-2', 'Beat 2', { act: 'act-1', order: 2, locations: ['loc-a', 'loc-c'], requires: ['item-a', 'item-d', 'item-h'] }),
  make('beats', 'beat-3', 'Beat 3', { act: 'act-2', order: 1, locations: ['loc-a', 'loc-d'], requires: ['puz-a', 'dlg-a', 'clue-c'], reveals: ['sec-a'] }),
  make('beats', 'beat-4', 'Beat 4', { act: 'act-2', order: 2 }),
  make('beats', 'beat-5', 'Beat 5', { act: 'act-2', order: 3, locations: ['loc-a', 'loc-f', 'loc-j'], requires: ['clue-j'] }),
  make('locations', 'loc-a', 'Place A'),
  make('locations', 'loc-b', 'Place B'),
  make('locations', 'loc-c', 'Place C'),
  make('locations', 'loc-c1', 'Room C1', { parent: 'loc-c' }),
  make('locations', 'loc-d', 'Place D'),
  make('locations', 'loc-e', 'Place E'),
  make('locations', 'loc-e1', 'Room E1', { parent: 'loc-e' }),
  make('locations', 'loc-f', 'Place F'),
  make('locations', 'loc-g', 'Place G'),
  make('locations', 'loc-h', 'Place H'),
  make('locations', 'loc-j', 'Place J'),
  make('characters', 'char-p', 'Person P', { role: 'protagonist' }),
  make('characters', 'char-q', 'Person Q'),
  make('items', 'item-a', 'Item A', { role: 'key', location: 'loc-b' }),
  make('items', 'item-b', 'Item B', { role: 'key', location: 'loc-e' }),
  make('items', 'item-c', 'Item C', { role: 'flavor' }),
  make('items', 'item-d', 'Item D', { role: 'key', location: 'loc-d' }),
  make('items', 'item-e', 'Item E', { holder: 'char-p' }),
  make('items', 'item-f', 'Item F', { role: 'key', holder: 'char-q' }),
  make('items', 'item-g', 'Item G', { role: 'flavor', location: 'loc-a' }),
  make('items', 'item-h', 'Item H', { role: 'key', location: 'loc-h' }),
  make('items', 'item-k', 'Item K', { role: 'optional', location: 'loc-a', obtainedIn: 'beat-3' }),
  make('items', 'item-m', 'Item M', { role: 'key', location: 'loc-b', obtainedIn: 'beat-3' }),
  make('items', 'item-n', 'Item N', { role: 'key', location: 'loc-f' }),
  make('puzzles', 'puz-a', 'Puzzle A', { location: 'loc-c1', requiresItems: ['item-a'], unlocks: ['clue-b', 'loc-g'] }),
  make('puzzles', 'puz-b', 'Puzzle B', { beat: 'beat-1', requiresItems: ['item-b'] }),
  make('puzzles', 'puz-c', 'Puzzle C', { beat: 'beat-2', requiresItems: ['item-d'] }),
  make('puzzles', 'puz-d', 'Puzzle D', { beat: 'beat-3', location: 'loc-a', unlocks: ['loc-d'] }),
  make('puzzles', 'puz-f', 'Puzzle F', { beat: 'beat-5', requiresItems: ['item-b'], unlocks: ['loc-f'] }),
  make('puzzles', 'puz-h', 'Puzzle H', { beat: 'beat-2', unlocks: ['loc-h'] }),
  make('puzzles', 'puz-j', 'Puzzle J', { beat: 'beat-3', requiresItems: ['item-b'], unlocks: ['loc-j'] }),
  make('clues', 'clue-a', 'Clue A', { beat: 'beat-1' }),
  make('clues', 'clue-b', 'Clue B'),
  make('clues', 'clue-c', 'Clue C', { derivedFrom: ['clue-a', 'clue-b'] }),
  make('clues', 'clue-d', 'Clue D', { via: 'item-d' }),
  make('clues', 'clue-e', 'Clue E'),
  make('clues', 'clue-f', 'Clue F', { foundAt: 'loc-a', beat: 'beat-3' }),
  make('clues', 'clue-j', 'Clue J', { foundAt: 'loc-j' }),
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
  make('dialogues', 'dlg-b', 'Dialogue B', { character: 'char-q', location: 'loc-a', beat: 'beat-1', nodes: [{ key: 'n1', prompt: 'Hello' }] }),
];

// The places of each beat, before any lock.
{
  const access = locationAccess(buildIndex(base));
  assert.equal(access.tracked, true);
  assert.deepEqual(sorted(access.openAt.get('beat-1')!), ['loc-a', 'loc-b', 'loc-h']);
  assert.deepEqual(sorted(access.openAt.get('beat-1a')!), ['loc-a', 'loc-b', 'loc-h'], 'a moment without places uses those of its beat');
  assert.deepEqual(sorted(access.openAt.get('beat-2')!), ['loc-a', 'loc-c', 'loc-c1'], 'a place brings everything inside it');
  assert.deepEqual(sorted(access.openAt.get('beat-4')!), []);
  assert.deepEqual(sorted(access.openAt.get('beat-5')!), ['loc-a', 'loc-f', 'loc-j']);
  assert.equal(access.firstOpen.get('loc-a'), 'beat-1');
  assert.equal(access.firstOpen.get('loc-c1'), 'beat-2');
  assert.equal(access.firstOpen.get('loc-d'), 'beat-3');
  assert.equal(access.firstOpen.has('loc-e'), false);
  assert.equal(access.firstOpen.has('loc-g'), false, 'a puzzle that unlocks a place does not put it in a beat');
}

{
  const p = run(base);
  assert.equal(p.tracked, true);
  assert.deepEqual(p.beats.map((b) => b.beat.id), ['beat-1', 'beat-1a', 'beat-2', 'beat-3', 'beat-4', 'beat-5']);

  // Place H is one of the beat's places and stays locked: the puzzle that unlocks it belongs to Beat 2.
  const one = step(p, 'beat-1');
  assert.deepEqual(one.places, ['loc-a', 'loc-b', 'loc-h']);
  assert.equal(one.placesFrom, undefined);
  assert.deepEqual(sorted(one.openLocations), ['loc-a', 'loc-b']);
  assert.deepEqual(one.lockedPlaces, [{ id: 'loc-h', by: 'puz-h' }]);
  assert.deepEqual(sorted(one.itemsNowObtainable), ['item-a', 'item-e'], 'an item with a beat of its own is not picked up before that beat');
  assert.deepEqual(one.flavorNowObtainable, ['item-g']);
  assert.deepEqual(one.cluesNowObtainable, ['clue-a']);
  assert.deepEqual(one.availableDialogues, ['dlg-b']);
  assert.deepEqual(one.puzzlesWaiting.map((x) => x.id), ['puz-b']);
  assert.equal(one.puzzlesWaiting[0].reason, 'needs Item B, which is at Place E, which is in no beat');
  assert.equal(one.act, 'act-1');

  const moment = step(p, 'beat-1a');
  assert.deepEqual(moment.places, ['loc-a', 'loc-b', 'loc-h']);
  assert.equal(moment.placesFrom, 'beat-1');
  assert.deepEqual(sorted(moment.openLocations), ['loc-a', 'loc-b']);
  assert.deepEqual(moment.availableDialogues, ['dlg-b'], 'a conversation that belongs to a beat lasts through its moments');
  assert.equal(moment.dialogues[0].exchanges[0].state, 'open');
  assert.equal(moment.act, 'act-1');

  // Item A came along from Beat 1. Item D and Item H are out of reach, each for its own reason.
  const two = step(p, 'beat-2');
  assert.deepEqual(two.blockers.map((b) => b.id), ['item-d', 'item-h']);
  assert.equal(two.blockers[0].reason, 'is at Place D, which is not part of the story until Beat 3');
  assert.equal(two.blockers[1].reason, 'is at Place H, which is not one of this beat\'s places');
  assert.equal(two.puzzlesWaiting.find((x) => x.id === 'puz-c')?.reason, 'needs Item D, which is at Place D, which is not part of the story until Beat 3');
  assert.equal(two.puzzlesWaiting.some((x) => x.id === 'puz-b'), false, 'a puzzle that belongs to a beat is not met after it');
  assert.deepEqual(two.availableDialogues, ['dlg-a'], 'a conversation with a beat and no end lasts for that beat only');
  // The exchange that needs Item A gives Place C, which unlocks it with the room inside it, where Puzzle A becomes solvable.
  assert.deepEqual(sorted(two.openLocations), ['loc-a', 'loc-c', 'loc-c1']);
  assert.deepEqual(two.lockedPlaces, []);
  assert.deepEqual(sorted(two.puzzlesNowSolvable), ['puz-a', 'puz-h']);
  assert.deepEqual(sorted(two.cluesNowObtainable), ['clue-b', 'clue-c']);
  assert.equal(two.openLocations.includes('loc-g'), false, 'a puzzle cannot make a place reachable that is not one of the beat\'s places');
  assert.equal(two.openLocations.includes('loc-h'), false, 'Puzzle H is solved here, where Place H is not one of the places');
  const talk = two.dialogues[0];
  assert.equal(talk.character, 'char-q');
  assert.deepEqual(talk.exchanges.map((x) => x.state), ['new', 'new', 'locked', 'locked', 'locked', 'locked', 'locked']);
  assert.equal(talk.exchanges[2].reason, 'needs Secret A, which comes out in Beat 3, later in the story');
  assert.equal(talk.exchanges[4].follows, 3);
  assert.deepEqual(talk.exchanges[3].needs.map((n) => n.id), ['item-b']);

  // Puzzle D unlocks Place D during the beat, so Item D is picked up in it.
  const three = step(p, 'beat-3');
  assert.deepEqual(three.blockers, []);
  assert.deepEqual(three.requirements.map((r) => r.met), [true, true, true]);
  assert.deepEqual(three.secretsRevealed, ['sec-a']);
  assert.equal(three.dialogues[0].exchanges[2].state, 'new');
  assert.deepEqual(sorted(three.openLocations), ['loc-a', 'loc-d']);
  assert.deepEqual(three.lockedPlaces, []);
  assert.deepEqual(sorted(three.itemsNowObtainable), ['item-d', 'item-k']);
  assert.deepEqual(three.cluesNowObtainable, ['clue-d', 'clue-f']);
  assert.deepEqual(three.puzzlesNowSolvable, ['puz-d'], 'Puzzle C belongs to Beat 2 and cannot be solved later');
  assert.deepEqual(three.puzzlesWaiting.map((x) => x.id), ['puz-j']);

  const four = step(p, 'beat-4');
  assert.deepEqual(four.places, []);
  assert.deepEqual(four.openLocations, [], 'a beat without places has nowhere to go');
  assert.deepEqual(four.availableDialogues, []);
  assert.equal(four.modelled, false);

  const five = step(p, 'beat-5');
  assert.deepEqual(five.availableDialogues, [], 'the dialogue ended with Beat 3');
  assert.deepEqual(sorted(five.openLocations), ['loc-a']);
  assert.deepEqual(five.lockedPlaces, [{ id: 'loc-f', by: 'puz-f' }, { id: 'loc-j' }]);
  assert.equal(five.blockers[0].reason, 'is at Place J, which is locked, and nothing unlocks it in this beat');
  assert.equal(five.puzzlesWaiting.find((x) => x.id === 'puz-f')?.reason, 'needs Item B, which is at Place E, which is in no beat');
  assert.equal(p.blockerCount, 3);

  assert.equal(never(p, 'item-b')?.reason, 'is at Place E, which is in no beat');
  assert.equal(never(p, 'item-f')?.reason, 'is held by Person Q, and no exchange gives it');
  assert.equal(never(p, 'item-c'), undefined, 'flavor items are never a finding');
  assert.equal(never(p, 'item-h')?.reason, 'is at Place H, which is locked until Puzzle H is done');
  assert.equal(never(p, 'item-m')?.reason, 'can only be obtained in Beat 3, where it is at Place B, which is not one of that beat\'s places');
  assert.equal(never(p, 'item-n')?.reason, 'is at Place F, which is locked until Puzzle F is done');
  assert.equal(never(p, 'clue-j')?.reason, 'is at Place J, which is locked, and nothing unlocks it in Beat 5');
  assert.equal(never(p, 'puz-b')?.reason, 'can only be solved in Beat 1, where it needs Item B, which is at Place E, which is in no beat');
  assert.equal(never(p, 'puz-c')?.reason, 'can only be solved in Beat 2, where it needs Item D, which is at Place D, which is not part of the story until Beat 3');
  assert.equal(never(p, 'clue-e')?.reason, 'has no place, item, beat or exchange it comes from');
  assert.equal(never(p, 'loc-e')?.reason, 'is in no beat');
  assert.equal(never(p, 'loc-e1')?.reason, 'is inside Place E, which is in no beat');
  assert.equal(never(p, 'loc-g')?.reason, 'is in no beat');
  assert.equal(never(p, 'loc-h')?.reason, 'is locked until Puzzle H is done, and is in no beat after that');
  assert.equal(never(p, 'loc-f')?.reason, 'is locked, and Puzzle F is never done');
  assert.equal(never(p, 'loc-c'), undefined);
  assert.equal(never(p, 'dlg-a', 3)?.reason, 'needs Item B, which is at Place E, which is in no beat; the conversation ends with Beat 3');
  assert.match(never(p, 'dlg-a', 4)?.reason ?? '', /^follows "Four", which needs Item B/);
  assert.match(never(p, 'dlg-a', 5)?.reason ?? '', /^follows "nope", which does not exist/);
  assert.match(never(p, 'dlg-a', 6)?.reason ?? '', /^needs Beat 4, which comes later in the story/);
  assert.equal(never(p, 'dlg-b', 0), undefined);
  assert.deepEqual(p.obtained.get('item-a'), { index: 0, beat: 'beat-1', how: 'location', from: 'loc-b' });
  assert.deepEqual(p.obtained.get('clue-b'), { index: 2, beat: 'beat-2', how: 'puzzle', from: 'puz-a' });
  assert.deepEqual(p.obtained.get('item-k'), { index: 3, beat: 'beat-3', how: 'location', from: 'loc-a' });
  assert.deepEqual(p.obtained.get('clue-f'), { index: 3, beat: 'beat-3', how: 'location', from: 'loc-a' });
}

// A place given by an exchange that needs something inside that very place stays locked.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 1, locations: ['loc-a', 'loc-b'] }),
    make('locations', 'loc-a', 'Place A'),
    make('locations', 'loc-b', 'Place B'),
    make('locations', 'loc-b1', 'Room B1', { parent: 'loc-b' }),
    make('items', 'item-a', 'Item A', { role: 'key', location: 'loc-b1' }),
    make('dialogues', 'dlg-a', 'Dialogue A', { nodes: [{ key: 'n1', prompt: 'One', requires: ['item-a'], gives: ['loc-b'] }] }),
  ]);
  const one = step(p, 'beat-1');
  assert.deepEqual(one.openLocations, ['loc-a']);
  assert.deepEqual(one.lockedPlaces, [{ id: 'loc-b', by: 'dlg-a' }, { id: 'loc-b1', by: 'dlg-a', inside: 'loc-b' }], 'a lock covers everything inside the place');
  assert.equal(never(p, 'item-a')?.reason, 'is at Room B1, which is inside Place B, which is locked until Dialogue A is done');
  assert.equal(never(p, 'loc-b')?.reason, 'is locked, and Dialogue A is never done');
  assert.equal(never(p, 'loc-b1')?.reason, 'is inside Place B, which is locked, and Dialogue A is never done');
  assert.ok(never(p, 'dlg-a', 0));
}

// No beat has a place: every place counts as reachable in every beat, nothing is locked, and no place is reported.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 1 }),
    make('locations', 'loc-a', 'Place A'),
    make('locations', 'loc-b', 'Place B'),
    make('items', 'item-a', 'Item A', { role: 'key', location: 'loc-a' }),
    make('items', 'item-b', 'Item B', { role: 'key', location: 'loc-b' }),
    make('puzzles', 'puz-a', 'Puzzle A', { requiresItems: ['item-zzz'], unlocks: ['loc-b'] }),
  ]);
  assert.equal(p.tracked, false);
  assert.deepEqual(step(p, 'beat-1').places, []);
  assert.deepEqual(sorted(step(p, 'beat-1').openLocations), ['loc-a', 'loc-b']);
  assert.deepEqual(step(p, 'beat-1').lockedPlaces, []);
  assert.deepEqual(sorted(step(p, 'beat-1').itemsNowObtainable), ['item-a', 'item-b']);
  assert.deepEqual(p.never.map((f) => f.id), ['puz-a']);
}

// Moments, branches and cut entries.
{
  const all = [
    make('branches', 'br-a', 'Branch A'), make('branches', 'br-b', 'Branch B'),
    make('beats', 'beat-1', 'Beat 1', { order: 1, locations: ['loc-a', 'loc-cut'] }),
    make('beats', 'beat-1a', 'Moment 1a', { order: 1, parent: 'beat-1' }),
    make('beats', 'beat-1b', 'Moment 1b', { order: 2, parent: 'beat-1', locations: ['loc-b'] }),
    make('beats', 'beat-1c', 'Moment 1c', { order: 1, parent: 'beat-1b' }),
    make('beats', 'beat-2', 'Beat 2', { order: 2, branches: ['br-b'] }),
    make('beats', 'beat-3', 'Beat 3', { order: 3, status: 'cut' }),
    make('locations', 'loc-a', 'Place A'),
    make('locations', 'loc-b', 'Place B'),
    make('locations', 'loc-cut', 'Place C', { status: 'cut' }),
    make('dialogues', 'dlg-a', 'Dialogue A', { until: 'beat-1', nodes: [{ key: 'n1' }] }),
    make('dialogues', 'dlg-b', 'Dialogue B', { location: 'loc-a', nodes: [{ key: 'n1' }] }),
    make('clues', 'clue-a', 'Clue A', { beat: 'beat-2' }),
    make('clues', 'clue-b', 'Clue B', { beat: 'beat-3' }),
    make('puzzles', 'puz-a', 'Puzzle A', { beat: 'beat-1', location: 'loc-b' }),
  ];
  const a = run(all, 'br-a');
  assert.deepEqual(a.beats.map((b) => b.beat.id), ['beat-1', 'beat-1a', 'beat-1b', 'beat-1c']);
  assert.deepEqual(step(a, 'beat-1').places, ['loc-a'], 'a cut place is not one of the places');
  assert.deepEqual(step(a, 'beat-1a').openLocations, ['loc-a']);
  assert.deepEqual(step(a, 'beat-1b').openLocations, ['loc-b'], 'a moment with places of its own does not use those of its beat');
  assert.equal(step(a, 'beat-1b').placesFrom, undefined);
  assert.deepEqual(step(a, 'beat-1c').openLocations, ['loc-b'], 'the nearest beat above with places counts');
  assert.equal(step(a, 'beat-1c').placesFrom, 'beat-1b');
  assert.deepEqual(step(a, 'beat-1c').availableDialogues, ['dlg-a'], 'a beat lasts through its moments');
  assert.deepEqual(step(a, 'beat-1a').availableDialogues, ['dlg-a', 'dlg-b'], 'a conversation without a beat can be had wherever its place is one of the places');
  assert.deepEqual(step(a, 'beat-1').puzzlesWaiting.map((x) => x.id), ['puz-a']);
  assert.equal(step(a, 'beat-1').puzzlesWaiting[0].reason, 'is at Place B, which is not part of the story until Moment 1b');
  assert.deepEqual(step(a, 'beat-1b').puzzlesNowSolvable, ['puz-a'], 'a puzzle of a beat can be solved in one of its moments');
  assert.equal(never(a, 'clue-a')?.reason, 'is available from Beat 2, which is in another branch');
  assert.equal(never(a, 'clue-b')?.reason, 'is available from Beat 3, which is cut');
  assert.equal(never(run(all, 'br-b'), 'clue-a'), undefined);
}

// Loops and rubbish must neither hang nor throw.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 'x', requires: ['puz-a', 'item-zzz', 7, null], locations: 'loc-a', parent: 'beat-2' }),
    make('beats', 'beat-2', 'Beat 2', { parent: 'beat-1', act: 5, locations: [{}, 7, 'loc-zzz', 'item-a'] }),
    make('locations', 'loc-a', 'Place A', { parent: 'loc-b' }),
    make('locations', 'loc-b', 'Place B', { parent: 'loc-a' }),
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
  assert.equal(p.tracked, false, 'a beat whose places are not locations has none');
  assert.deepEqual(p.beats[0].blockers.map((b) => b.id), ['puz-a', 'item-zzz']);
  assert.equal(p.beats[0].blockers[1].reason, 'does not exist');
  assert.match(never(p, 'item-b')?.reason ?? '', /^is unlocked by Puzzle C, which needs Item B first$/);
  assert.ok(never(p, 'puz-a') && never(p, 'clue-a') && never(p, 'dlg-a', 2) && never(p, 'dlg-a', 3));

  // Places inside each other in a circle, with a lock on one of them.
  const loop = run([
    make('beats', 'beat-1', 'Beat 1', { order: 1, locations: ['loc-a'] }),
    make('locations', 'loc-a', 'Place A', { parent: 'loc-b' }),
    make('locations', 'loc-b', 'Place B', { parent: 'loc-a' }),
    make('puzzles', 'puz-a', 'Puzzle A', { location: 'loc-b', unlocks: ['loc-a', 'loc-b'] }),
  ]);
  assert.deepEqual(loop.beats[0].openLocations, []);
  assert.equal(loop.beats[0].lockedPlaces.length, 2);
  assert.equal(never(loop, 'puz-a')?.reason, 'is at Place B, which is locked until Puzzle A is done');
}

// A computer or another interactable: used where it stands, in every beat that has its place.
{
  const p = run([
    make('beats', 'beat-1', 'Beat 1', { order: 1, locations: ['loc-a'] }),
    make('beats', 'beat-2', 'Beat 2', { order: 2, locations: ['loc-b'] }),
    make('locations', 'loc-a', 'Place A'),
    make('locations', 'loc-b', 'Place B'),
    make('interactables', 'obj-a', 'Terminal A', { kind: 'terminal', location: 'loc-b' }),
    make('interactables', 'obj-n', 'Terminal N'),
    // Intel found in it is had in the first beat where it can be used.
    make('clues', 'clue-a', 'Clue A', { via: 'obj-a' }),
    make('clues', 'clue-n', 'Clue N', { via: 'obj-n' }),
    // What it holds is a tree of things to open: it happens where the interactable stands, with no place of its own named.
    make('dialogues', 'dlg-a', 'Using Terminal A', { character: 'obj-a', nodes: [{ key: 'n1', kind: 'open', prompt: 'Open the mail', gives: ['clue-b'] }, { key: 'n2', kind: 'use', prompt: 'Turn off the alarm', gives: ['loc-c'] }] }),
    make('clues', 'clue-b', 'Clue B'),
    make('locations', 'loc-c', 'Place C'),
    // A puzzle that needs the interactable can be solved only where it can be used.
    make('puzzles', 'puz-a', 'Puzzle A', { location: 'loc-b', requiresItems: ['obj-a'] }),
    make('puzzles', 'puz-early', 'Puzzle early', { location: 'loc-a', requiresItems: ['obj-a'] }),
  ]);
  assert.deepEqual([p.obtained.get('clue-a')?.index, p.obtained.get('clue-a')?.how, p.obtained.get('clue-a')?.from], [1, 'location', 'loc-b']);
  assert.equal(p.obtained.get('clue-b')?.index, 1, 'given by opening the mail');
  assert.equal(p.obtained.get('puz-a')?.index, 1);
  assert.ok(!p.obtained.has('puz-early'), 'the terminal is not in that place');
  assert.deepEqual(step(p, 'beat-1').dialogues, []);
  const used = step(p, 'beat-2').dialogues[0];
  assert.deepEqual([used.id, used.character, used.location], ['dlg-a', 'obj-a', 'loc-b']);
  assert.equal(never(p, 'clue-n')?.reason, 'is found in Terminal N, which is in no place yet');
}

assert.deepEqual(run([]).beats, []);
console.log('playthrough: all checks passed');
