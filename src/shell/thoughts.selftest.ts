// Run with: node src/shell/thoughts.selftest.ts
import assert from 'node:assert/strict';
import { enqueue, showFor, THOUGHT_MAX, trimThought, WAITING } from './thoughts.ts';

assert.equal(trimThought('  Changed   The forest \n'), 'Changed The forest');
const long = trimThought('Gave each witness a motive because the case had no suspects yet and nobody in the village had a reason to lie about the path');
assert.ok(long.length <= THOUGHT_MAX + 1 && long.endsWith('…'), 'a long line is cut and marked');
assert.ok(!/\s…$/.test(long), 'the cut is at a word, with no space before the mark');
assert.ok(trimThought('x'.repeat(300)).length === THOUGHT_MAX + 1, 'a line without spaces is cut hard');

assert.deepEqual(enqueue([], null, 'One'), ['One']);
assert.deepEqual(enqueue([], 'One', 'One'), [], 'a repeat of the line on show is left out');
assert.deepEqual(enqueue(['One'], 'Zero', 'One'), ['One'], 'a repeat of the last waiting line is left out');
assert.deepEqual(enqueue(['One'], 'One', 'Two'), ['One', 'Two']);
assert.deepEqual(enqueue([], null, '   '), [], 'an empty line is left out');
let waiting: string[] = [];
for (let i = 1; i <= 10; i++) waiting = enqueue(waiting, null, `Line ${i}`);
assert.equal(waiting.length, WAITING);
assert.deepEqual(waiting, ['Line 8', 'Line 9', 'Line 10'], 'over the limit the oldest waiting lines go');

assert.equal(showFor('Hm'), 2400);
assert.equal(showFor('x'.repeat(500)), 6000);
console.log('thoughts: all checks passed');
