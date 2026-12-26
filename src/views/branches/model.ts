// Branches as data: the fork tree, what each version has that the shared story does not, and the
// state changes that need a question first.

import type { Beat, Branch, CollectionKey, Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS } from '../../../shared/schema.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { orderedBeats } from '../../../shared/access.ts';
import { branchLineage } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { byName, patchEntity } from '../../lib/store.ts';
import { asString, asStrings, plural } from '../../lib/util.ts';
import { confirm, toast } from '../../ui/index.ts';

const DEF = COLLECTION_BY_KEY.branches;
export const branchField = (key: string): FieldDef => DEF.fields.find((f) => f.key === key) ?? { key, label: key, type: 'text' };
export const STATES = branchField('state').options ?? [];
export const COLOURS = (branchField('color').options ?? []).map((o) => ({ value: o.value as Hue, label: o.label }));

export const hueOf = (b: Entity | undefined): Hue => COLOURS.find((c) => c.value === b?.color)?.value ?? 'coral';
export const stateOf = (b: Entity): string => asString(b.state) || 'exploring';

/** The branch this one was forked from, ignoring links to nothing and loops. */
export function parentBranch(b: Entity, index: BadgerIndex): Branch | undefined {
  const p = index.byId.get(asString(b.parent));
  if (p?.type !== 'branches' || p.status === 'cut' || p.id === b.id) return undefined;
  return branchLineage(p.id, index).includes(b.id) ? undefined : (p as Branch);
}

/** Every branch that is not cut, each followed by the branches forked from it. */
export function branchesInOrder(index: BadgerIndex): Branch[] {
  const all = (index.byType.branches as Branch[]).filter((b) => b.status !== 'cut').sort(byName);
  const out: Branch[] = [];
  const visit = (parent: string | undefined) => {
    for (const b of all) if (parentBranch(b, index)?.id === parent) { out.push(b); visit(b.id); }
  };
  visit(undefined);
  return out;
}

export interface Group { type: CollectionKey; items: Entity[] }

export interface Contents { shared: Group[]; own: Map<string, Group[]> }

const byCollection = (entries: Entity[]): Group[] =>
  COLLECTION_KEYS.map((type) => ({ type, items: entries.filter((e) => e.type === type).sort(byName) })).filter((g) => g.items.length > 0);

/** What is in every version, and what each branch adds itself (not what it inherits). */
export function contentsOf(index: BadgerIndex): Contents {
  const live = [...index.byId.values()].filter((e) => e.type !== 'branches' && e.type !== 'requests' && e.status !== 'cut');
  const own = new Map<string, Entity[]>();
  const shared: Entity[] = [];
  for (const e of live) {
    const ids = asStrings(e.branches);
    if (!ids.length) shared.push(e);
    for (const id of new Set(ids)) { const list = own.get(id); if (list) list.push(e); else own.set(id, [e]); }
  }
  return { shared: byCollection(shared), own: new Map([...own].map(([id, list]) => [id, byCollection(list)])) };
}

export interface StoryBeat { beat: Beat; own: boolean; moment: boolean; actId: string }

/** The beats of one version in telling order. */
export function storyOf(branch: Branch, index: BadgerIndex): StoryBeat[] {
  let last = '';
  return orderedBeats(index, branch.id).map((beat) => {
    const parent = index.byId.get(asString(beat.parent));
    const moment = parent?.type === 'beats';
    const own = asString(beat.act);
    // A moment without an act of its own is told in the act of the beat before it.
    last = own && index.byId.get(own)?.type === 'acts' ? own : moment ? last : '';
    return { beat, own: asStrings(beat.branches).includes(branch.id), moment, actId: last };
  });
}

/** "3 lore facts". Built from the singular: some collection titles (Lore, Timeline, Glossary) are not plurals. */
export const nounFor = (type: CollectionKey, n: number): string => plural(n, COLLECTION_BY_KEY[type].singular.toLowerCase());

// ───────────────────────── changing state ─────────────────────────

const quietly = (p: Promise<unknown>) => { void p.catch(() => undefined); };

/** Every route to a new state goes through here, so choosing and rejecting always ask the same question. */
export async function changeState(branch: Entity, state: string, all: Branch[]): Promise<void> {
  if (stateOf(branch) === state && branch.state) return;
  if (state === 'rejected' && !(await confirm({ title: `Reject "${branch.name}"?`, message: 'It leaves the comparison. Nothing in it is deleted.', confirmLabel: 'Reject', danger: true }))) return;
  if (state === 'chosen') {
    const others = all.filter((b) => b.id !== branch.id && b.state === 'chosen');
    if (others.length) {
      const names = others.map((b) => `"${b.name}"`).join(' and ');
      const back = await confirm({
        title: `${names} ${others.length === 1 ? 'is' : 'are'} already chosen`,
        message: `"${branch.name}" will be chosen too. Set ${names} back to favored?`,
        confirmLabel: 'Set back to favored', cancelLabel: 'Keep both chosen',
      });
      if (back) for (const b of others) quietly(patchEntity(b.id, { state: 'favored' }));
    }
  }
  quietly(patchEntity(branch.id, { state }));
}

/** Entries of any kind tagged with this branch, cut ones included, so none is left behind. */
export const taggedWith = (id: string, index: BadgerIndex): Entity[] =>
  [...index.byId.values()].filter((e) => e.type !== 'branches' && asStrings(e.branches).includes(id));

/** Make everything in a branch part of every version. Returns after all entries are written. */
export async function mergeIntoShared(branch: Entity, entries: Entity[]): Promise<void> {
  const before = entries.map((e) => ({ id: e.id, branches: e.branches ?? null }));
  // Dropping only this branch's id from an entry that also names another branch would take the entry
  // out of the merged story, so the whole limit goes: no branches = shared by all.
  const results = await Promise.allSettled(entries.map((e) => patchEntity(e.id, { branches: null })));
  const done = results.filter((r) => r.status === 'fulfilled').length;
  if (!done) return;
  toast(`${done === 1 ? '1 entry is' : `${done} entries are`} now in every version`, {
    tone: 'ok', detail: branch.name, duration: 12000,
    action: { label: 'Undo', run: () => { for (const b of before) quietly(patchEntity(b.id, { branches: b.branches })); } },
  });
}
