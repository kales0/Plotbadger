// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning src/entity/silhouette.selftest.ts
// Invented characters and the bundled example only; nothing here is story content.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Entity } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { drawingOf, SILHOUETTES } from './silhouetteShapes.ts';
import { seed, silhouetteFor, standInAngle, standInHue, standInOf, standInOrder } from './standIn.ts';

const who = (id: string, fields: Record<string, unknown> = {}): Entity => ({ id, type: 'characters', name: id, ...fields });
const drawn = (fields: Record<string, unknown>, id = 'char-test'): string => silhouetteFor(who(id, fields));

// ───────────── the drawings ─────────────

const keys = SILHOUETTES.map((s) => s.key);
assert.ok(keys.length >= 30, 'at least thirty drawings');
assert.equal(new Set(keys).size, keys.length, 'no key twice');
const field = COLLECTION_BY_KEY.characters.fields.find((f) => f.key === 'standIn');
assert.ok(field && field.type === 'select' && !field.card, 'the schema has the field, and not on cards');
assert.deepEqual(field.options?.map((o) => [o.value, o.label]), SILHOUETTES.map((s) => [s.key, s.label]), 'the choices of the field are the drawings');
assert.ok(!COLLECTION_BY_KEY.characters.listDefaults?.facts?.includes('standIn'), 'not on list rows');
for (const s of SILHOUETTES) {
  const { body, cut, over } = drawingOf(s.key);
  assert.ok(body.length > 0, `${s.key} draws something`);
  for (const part of [...body, ...cut, ...over]) assert.match(part.d, /^M[-\d. ]+[A-Za-z]/, `${s.key} has path data that starts with a move`);
  assert.ok(over.length === 0 || cut.length > 0, `${s.key} fills on top only where something was cut`);
}
assert.equal(drawingOf('no-such-drawing'), drawingOf('person'), 'an unknown key draws the plain person');

// ───────────── order of precedence ─────────────

// 1. The choice stored on the character wins over everything its text says.
assert.equal(drawn({ name: 'The Wolf', nature: 'creature', standIn: 'owl' }), 'owl');
assert.equal(drawn({ name: 'Grandmother', standIn: 'robot' }), 'robot');
// A value that is no drawing is ignored, not shown as nothing.
assert.equal(drawn({ name: 'The Wolf', standIn: 'wolfhound' }), 'wolf');
assert.equal(drawn({ name: 'Somebody', standIn: '' }), 'person');

// 2. A named animal or race, where the nature does not say otherwise.
assert.equal(drawn({ name: 'The Wolf' }), 'wolf');
assert.equal(drawn({ name: 'Gatekeeper', summary: 'An old elf who keeps the north gate.' }), 'elf');
assert.equal(drawn({ name: 'Bramble', summary: 'A patient, well-fed bear.' }), 'bear');
assert.equal(drawn({ name: 'Ash', nature: 'creature' }), 'creature');
assert.equal(drawn({ name: 'Ash', nature: 'creature', body: 'Nobody has seen it whole.\n\nThe villagers call it a dragon.' }), 'creature');
assert.equal(drawn({ name: 'Ash', nature: 'creature', appearance: 'A small green dragon with one torn wing.' }), 'dragon');
assert.equal(drawn({ name: 'Mister Fox', summary: 'Sells maps of places that do not exist.' }), 'fox');
assert.equal(drawn({ name: 'Old Bones', nature: 'Skeleton' }), 'skeleton', 'a nature typed in by the author is read too');

// What the character meets, keeps or hunts is not what it is.
assert.equal(drawn({ name: 'Mira', summary: 'A girl chased by a wolf.' }), 'girl');
assert.equal(drawn({ name: 'Tam', summary: 'Keeps a cat and a secret.' }), 'person');
assert.equal(drawn({ name: 'Tam', summary: 'Hunts wolves for the bounty.' }), 'person');
assert.ok(drawn({ name: 'Tam', summary: 'A giant spider lives in his cellar.' }).startsWith('man'), 'a giant spider is no giant');
assert.equal(drawn({ name: 'Hob', summary: 'A giant who sleeps under the bridge.' }), 'giant');

// 3. Machines. The nature the author set is not second-guessed by a name.
assert.equal(drawn({ name: 'Raven', nature: 'ai', summary: 'Runs the station and listens to everything.' }), 'ai');
assert.equal(drawn({ name: 'Unit Nine', nature: 'ai', summary: 'A cleaning robot that has started keeping notes.' }), 'robot');
assert.equal(drawn({ name: 'Nine', nature: 'ai', appearance: 'An android in a borrowed coat.' }), 'android');
assert.equal(drawn({ name: 'Wolf', nature: 'cyborg' }), 'cyborg');
assert.equal(drawn({ name: 'Wolf', nature: 'human' }), 'person', 'a person nicknamed after an animal stays a person');
assert.equal(drawn({ name: 'Tin', summary: 'A robot who wants a name.' }), 'robot');
assert.equal(drawn({ name: 'Echo', summary: 'An artificial intelligence that answers the phones.' }), 'ai');

// 4. People: what they wear, then age, then man or woman.
assert.equal(drawn({ name: 'The Stranger', summary: 'A woman in a grey cloak.' }), 'hooded');
assert.equal(drawn({ name: 'Inspector', appearance: 'Never seen without his hat.' }), 'hat');
assert.equal(drawn({ name: 'Old Tom' }), 'elder');
assert.equal(drawn({ name: 'Nan', summary: 'An elderly woman who runs the ferry.' }), 'elder-woman');
assert.equal(drawn({ name: 'Pip', summary: 'A boy who carries messages.' }), 'child');
assert.equal(drawn({ name: 'Garrick', appearance: 'Broad, bearded, slow to speak.' }), 'bearded');
assert.equal(drawn({ name: 'Merle', summary: 'A wizard who has lost his book.' }), 'wizard');
assert.equal(drawn({ name: 'Sir Aldous', summary: 'A knight without a horse.' }), 'knight');
assert.equal(drawn({ name: 'Edda', summary: 'An old friend of the miller.' }), 'person', 'an old friend is not an old person');
assert.equal(drawn({ name: 'The fisherman' }, 'char-a'), drawn({ name: 'A man' }, 'char-a'), 'a word that ends in man is a man');
assert.ok(['man', 'man-suit', 'man-curly'].includes(drawn({ name: 'The King' })));
assert.ok(['woman-long', 'woman-bun', 'woman-bob', 'woman-ponytail'].includes(drawn({ name: 'The Queen' })));
// Pronouns decide where no word does, and only when one kind outnumbers the other.
assert.ok(drawn({ name: 'Sal', body: 'She keeps the books. Her ledgers are never wrong.' }).startsWith('woman-'));
assert.ok(drawn({ name: 'Sal', body: 'He keeps the books. His ledgers are never wrong.' }).startsWith('man'));
assert.equal(drawn({ name: 'Sal', body: 'She owes him money and he owes her an answer.' }), 'person');
// What the character wants is about other people as often as not, so it is not read.
assert.equal(drawn({ name: 'Sal', want: 'To bring her grandmother home.' }), 'person');

// 5. Nothing known: the plain person.
assert.equal(drawn({ name: 'Sal' }), 'person');
assert.equal(drawn({ name: 'Sal', nature: 'unknown' }), 'person');
assert.equal(drawn({ name: '', summary: 42, body: null, nature: ['x'] }), 'person', 'fields of the wrong kind are read as empty');

// ───────────── variants ─────────────

const men = new Set(['char-a', 'char-b', 'char-c', 'char-d', 'char-e', 'char-f', 'char-g', 'char-h'].map((id) => drawn({ name: 'A man' }, id)));
assert.ok(men.size > 1, 'men with different ids are not all the same drawing');
assert.equal(drawn({ name: 'A man' }, 'char-a'), drawn({ name: 'A man' }, 'char-a'), 'and one id always gets the same one');
assert.equal(seed('char-a'), seed('char-a'));
const cached = who('char-cache', { name: 'The Owl' });
assert.equal(standInOf(cached), 'owl');
assert.equal(standInOf(cached), standInOf(cached));

// ───────────── the bundled example ─────────────

const dir = path.join(import.meta.dirname, '../../examples/red-riding-hood/characters');
const example = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
  const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as Entity;
  return [e.name, e]; // by name: an id says nothing about the entry
}));
assert.deepEqual(Object.keys(example).sort(), ['Grandmother', 'Mother', 'Red', 'The Wolf', 'The woodcutter']);
assert.equal(silhouetteFor(example['The Wolf']), 'wolf');
assert.equal(silhouetteFor(example['Grandmother']), 'elder-woman');
assert.equal(silhouetteFor(example['Red']), 'hooded', 'a girl in a red cloak');
assert.ok(silhouetteFor(example['Mother']).startsWith('woman-'));
assert.equal(silhouetteFor(example['The woodcutter']), 'person', 'nothing says who the woodcutter is');

// ───────────── colour ─────────────

const cast = Object.values(example);
const order = standInOrder(cast);
assert.equal(new Set(order.map((id) => standInHue(id, order))).size, cast.length, 'the five of the example all differ');
// Oldest first, so someone new takes the next colour and nobody else changes theirs.
const before = order.map((id) => standInHue(id, order));
const withNew = standInOrder([who('char-aaa', { createdAt: '2031-01-01T00:00:00.000Z' }), ...cast]);
assert.deepEqual(order.map((id) => standInHue(id, withNew)), before);
assert.equal(standInHue('char-aaa', withNew), standInAngle(cast.length));
// There is no last colour: sixty characters get sixty colours, none of them the yellow of items or the green of places,
// and the ones dealt out next to each other are far apart on the wheel.
const angles = Array.from({ length: 60 }, (_, i) => standInAngle(i));
assert.equal(new Set(angles).size, 60, 'sixty characters, sixty colours');
assert.ok(angles.every((a) => a >= 0 && a < 360 && !(a >= 80 && a < 110) && !(a >= 150 && a < 180)), 'never the colour of items or of places');
const apart = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
for (let i = 1; i < 12; i++) assert.ok(apart(angles[i], angles[i - 1]) >= 60, `colours ${i - 1} and ${i} are far apart`);
for (let i = 0; i < 8; i++) for (let j = i + 1; j < 8; j++) assert.ok(apart(angles[i], angles[j]) >= 25, `of the first eight, ${i} and ${j} can be told apart`);
// Outside a project the id alone gives a colour, the same every time.
assert.equal(standInHue('char-alone'), standInHue('char-alone'));
assert.equal(standInHue('char-alone', []), standInHue('char-alone'));


// What the one-line summary says a character is comes before what the background says later.
assert.ok(silhouetteFor(who('char-pilot', { name: 'The pilot', summary: 'The player character. A female pilot. Name undecided.', body: 'Later she learns that she is a robot.' })).startsWith('woman-'), 'the summary says a woman');
assert.ok(silhouetteFor(who('char-clerk', { name: 'The clerk', summary: 'A male clerk at the records office.' })).startsWith('man'), 'the summary says a man');

console.log(`silhouette.selftest: ${keys.length} drawings, all checks passed`);
