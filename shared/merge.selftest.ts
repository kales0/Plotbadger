// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning shared/merge.selftest.ts
// In-memory fixtures only; nothing here is story content.

import assert from 'node:assert/strict';
import type { CollectionKey, Entity, Project } from './types.ts';
import { mergeRefusal, planMerge } from './merge.ts';
import type { MergePlan } from './merge.ts';
import { validateEntity } from './validate.ts';

const e = (type: CollectionKey, id: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name: id.replace(/^[a-z]+-/, '').toUpperCase(), status: 'seed', ...fields });
const merge = (list: Entity[], stays: string, goes: string[], project: Project = { title: 'T' }): MergePlan => {
  const find = (id: string): Entity => list.find((x) => x.id === id)!;
  const before = JSON.stringify([list, project]);
  let n = 0;
  const plan = planMerge(find(stays), goes.map(find), list, project, { author: 'user', at: '2030-01-01T00:00:00.000Z', newId: () => `n${++n}` });
  assert.equal(JSON.stringify([list, project]), before, 'nothing given is modified');
  assert.deepEqual(validateEntity(plan.merged, plan.merged.id, plan.merged.type), []);
  return plan;
};
const patchOf = (plan: MergePlan, id: string): Record<string, unknown> | undefined => plan.changes.find((c) => c.id === id)?.patch;

// ───────────── what may be merged ─────────────

assert.equal(mergeRefusal('char-a', ['char-b']), undefined);
assert.match(mergeRefusal('char-a', ['fac-b'])!, /"char-a" is in characters and "fac-b" is in factions\. Only entries of the same collection/);
assert.match(mergeRefusal('char-a', ['char-b', 'char-a'])!, /with itself/);

// ───────────── fields of the entry that stays ─────────────

const third = e('characters', 'char-c');
const fields = merge([
  third, e('factions', 'fac-x'), e('factions', 'fac-y'),
  e('characters', 'char-a', {
    status: 'solid', summary: 'First.', body: 'Body A\n', want: 'Rest', role: 'ally', faction: 'fac-x', arc: 'Same', voice: 'Low', tags: ['Night', 'docks'], knows: ['One'], branches: ['br-a'],
    relationships: [{ to: 'char-b', rel: 'knows' }, { to: 'char-c', rel: 'sister' }], links: [{ to: 'char-b', rel: 'mirrors' }],
    rationale: { seed: 'Seed A', chain: [{ kind: 'because', text: 'One' }] }, notes: [{ id: 'x', text: 'Old' }], urls: [{ url: 'u1' }], extra: 1, bare: '  ',
  }),
  e('characters', 'char-b', {
    status: 'locked', summary: 'Second.', body: '\n  \nBody B with [[char-a]] and [[char-b|her]]', want: 'Work', need: 'Sleep', role: 'witness', faction: 'fac-y', arc: 'Same ', voice: 'High', tags: ['night', 'rain'], knows: ['one', 'Two'],
    relationships: [{ to: 'char-a', rel: 'knows' }, { to: 'char-c', rel: 'rival' }], links: [{ to: 'char-a', rel: 'mirrors' }, { to: 'fac-x', rel: 'fears' }],
    rationale: { seed: 'Seed B', chain: [{ kind: 'because', text: 'One' }, { kind: 'but', text: 'Two' }] }, urls: [{ url: 'u1' }, { url: 'u2' }], extra: 2, more: { kept: true }, bare: 'Filled',
  }),
], 'char-a', ['char-b']);
const { merged } = fields;
assert.deepEqual([merged.name, merged.status, merged.summary], ['A', 'solid', 'First.']);
assert.deepEqual([merged.want, merged.need, merged.role, merged.faction, merged.extra, merged.more, merged.bare], ['Rest', 'Sleep', 'ally', 'fac-x', 1, { kept: true }, 'Filled']);
assert.equal(merged.body, 'Body A\n\nSecond.\n\nBody B with [[char-a]] and [[char-a|her]]');
assert.deepEqual([merged.arc, merged.voice], ['Same', 'Low\n\nHigh'], 'the same text is not repeated');
assert.deepEqual([merged.tags, merged.knows, merged.branches], [['Night', 'docks', 'rain'], ['One', 'Two'], undefined]);
assert.deepEqual(merged.relationships, [{ to: 'char-c', rel: 'sister' }, { to: 'char-c', rel: 'rival' }], 'what the two were to each other is gone');
assert.deepEqual([merged.links, merged.urls], [[{ to: 'fac-x', rel: 'fears' }], [{ url: 'u1' }, { url: 'u2' }]]);
assert.deepEqual(merged.rationale, { seed: 'Seed A', chain: [{ kind: 'because', text: 'One' }, { kind: 'but', text: 'Two' }] });
assert.deepEqual(merged.notes, [{ id: 'x', text: 'Old' }, {
  id: 'n1', author: 'user', at: '2030-01-01T00:00:00.000Z', kind: 'comment',
  text: 'Merged with B (char-b).\nStory role: Witness\nFaction: Y (fac-y)\nWants: Work\nextra: 2\nReasoning seed: Seed B',
}]);
assert.deepEqual([[...fields.filled].sort(), [...fields.unlinked].sort(), fields.repointed], [['bare', 'links', 'more', 'need'], ['links', 'relationships'], []]);
assert.deepEqual([...fields.review].sort(), [
  'Background: the text of both entries was joined.',
  'Faction: "X (fac-x)" was kept and "Y (fac-y)" from B was not.',
  'Reasoning seed: "Seed A" was kept and "Seed B" from B was not.',
  'Reasoning: the steps of both entries were combined.',
  'Relationships: both entries have a row about C (char-c).',
  'Story role: "Ally" was kept and "Witness" from B was not.',
  'Summary: both entries had one, and the one from B was added to Background.',
  'Voice: the text of both entries was joined.',
  'Wants: "Rest" was kept and "Work" from B was not.',
  'extra: "1" was kept and "2" from B was not.',
]);
assert.deepEqual([fields.request?.name, fields.request?.state, fields.request?.targets], ['Review the merge of B into A', 'open', ['char-a']]);
assert.ok(fields.request!.summary.startsWith('B was merged into A, and the parts listed below came from both and may not agree.\n\n- '));
for (const x of fields.review) assert.ok(fields.request!.summary.includes(`\n- ${x}`));

const branches = merge([e('ideas', 'idea-a', { branches: ['br-a'] }), e('ideas', 'idea-b', { branches: ['br-b', 'br-a'], summary: 'Only here' })], 'idea-a', ['idea-b']);
assert.deepEqual([branches.merged.branches, branches.merged.summary], [['br-a', 'br-b'], 'Only here']);
assert.deepEqual([branches.review, branches.request], [[], null], 'nothing to disagree about');
assert.deepEqual(merge([e('ideas', 'idea-a', { body: 'Same' }), e('ideas', 'idea-b', { body: 'Same' })], 'idea-a', ['idea-b']).request, null);

// ───────────── everything that referred to the entry that goes ─────────────

const refs = merge([
  e('characters', 'char-a'), e('characters', 'char-b'), third,
  e('dialogues', 'dlg-x', { character: 'char-b' }),
  e('beats', 'beat-x', { characters: ['char-b', 'char-c', 'char-a'], body: '[[char-b]] meets [[char-b|her]], not [[char-bb]]' }),
  e('cases', 'case-x', { victims: ['char-c', 'char-b'], suspects: [{ who: 'char-a' }, { who: 'char-b' }, { who: 'char-b', motive: 'Money' }] }),
  e('scripts', 'script-x', { lines: [{ speaker: 'char-a', text: 'No.' }, { speaker: 'char-b', text: 'No.' }] }),
  e('ideas', 'idea-x', { links: [{ to: 'char-b', rel: 'about' }, { to: 'char-a', rel: 'about' }], custom: { deep: ['[[char-b]]'] }, rationale: { seed: '[[char-b]]' } }),
  e('ideas', 'idea-odd', { about: 'char-b', links: 'none', tags: [null, 5], rationale: 'x' }),
  e('ideas', 'idea-calm', { about: ['char-a'] }),
], 'char-a', ['char-b'], { title: 'T', premise: 'About [[char-b]].', pillars: [{ name: 'P', text: '[[char-b|Her]]' }] });
assert.deepEqual(refs.repointed, ['dlg-x', 'beat-x', 'case-x', 'script-x', 'idea-x', 'idea-odd']);
assert.deepEqual(patchOf(refs, 'dlg-x'), { character: 'char-a' });
assert.deepEqual(patchOf(refs, 'beat-x'), { characters: ['char-a', 'char-c'], body: '[[char-a]] meets [[char-a|her]], not [[char-bb]]' });
assert.deepEqual(patchOf(refs, 'case-x'), { victims: ['char-c', 'char-a'], suspects: [{ who: 'char-a' }, { who: 'char-a', motive: 'Money' }] });
assert.deepEqual(patchOf(refs, 'script-x'), { lines: [{ speaker: 'char-a', text: 'No.' }, { speaker: 'char-a', text: 'No.' }] }, 'a repeated line of a script is not a duplicate');
assert.deepEqual(patchOf(refs, 'idea-x'), { links: [{ to: 'char-a', rel: 'about' }], custom: { deep: ['[[char-a]]'] }, rationale: { seed: '[[char-a]]' } });
assert.deepEqual(patchOf(refs, 'idea-odd'), { about: 'char-a' });
assert.deepEqual(refs.project, { premise: 'About [[char-a]].', pillars: [{ name: 'P', text: '[[char-a|Her]]' }] });

// A branch is referred to by the base field of every entry in it.
assert.deepEqual(patchOf(merge([e('branches', 'br-a'), e('branches', 'br-b', { parent: 'br-a' }), e('ideas', 'idea-x', { branches: ['br-b', 'br-a'] })], 'br-a', ['br-b']), 'idea-x'), { branches: ['br-a'] });

// ───────────── several into one ─────────────

const many = merge([
  e('locations', 'loc-a', { access: 'By day' }), e('locations', 'loc-b', { parent: 'loc-c', access: 'By night' }), e('locations', 'loc-c', { tier: 'North', connections: [{ to: 'loc-b' }, { to: 'loc-d' }] }),
  e('locations', 'loc-d', { parent: 'loc-c', connections: [{ to: 'loc-b' }, { to: 'loc-c' }] }),
], 'loc-a', ['loc-b', 'loc-c']);
assert.deepEqual([many.merged.parent, many.merged.tier, many.merged.connections, many.merged.notes?.length], [undefined, 'North', [{ to: 'loc-d' }], 2]);
assert.deepEqual([many.repointed, patchOf(many, 'loc-d')], [['loc-d'], { parent: 'loc-a', connections: [{ to: 'loc-a' }] }]);
assert.equal(many.request?.name, 'Review the merge of B, C into A');

console.log('MERGE SELFTEST PASSED');
