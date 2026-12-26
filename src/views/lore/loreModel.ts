// Lore as an argument: what each fact rests on, what rests on it, and where that is shaky.

import type { Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef, FieldOption } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { patchEntity, useBadger } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import { asString, asStrings, isEmpty } from '../../lib/util.ts';

export const loreField = (key: string): FieldDef | undefined => COLLECTION_BY_KEY.lore.fields.find((f) => f.key === key);
export const CATEGORIES: FieldOption[] = loreField('category')?.options ?? [];
export const CERTAINTIES: FieldOption[] = loreField('certainty')?.options ?? [];
export const VISIBILITIES: FieldOption[] = loreField('visibility')?.options ?? [];

const CATEGORY_ICONS: Record<string, string> = {
  technology: 'Cpu', ai: 'Bot', 'mind-body': 'Brain', society: 'Users', economy: 'Coins', corporate: 'Building2', law: 'Scale',
  history: 'History', geography: 'Map', culture: 'Languages', 'daily-life': 'Coffee', other: 'BookOpen',
};
export const categoryIcon = (value: string): string => CATEGORY_ICONS[value] ?? 'BookOpen';
export const categoryHue = (value: string): Hue => CATEGORIES.find((c) => c.value === value)?.hue ?? 'slate';

/** A foundation that does not hold yet, and why. */
export interface Weak { id: string; name: string; why: string }

export interface Fact {
  id: string;
  e: Entity;
  category: string;
  certainty: string;
  visibility: string;
  restsOn: string[];
  supports: string[];
  tensions: string[];
  evidence: string[];
  implications: string[];
  weak: Weak[];
  /** Has a seed or at least one step of reasoning. */
  reasoned: boolean;
  /** Neither reasoning nor another fact stands behind it. */
  bare: boolean;
}

export interface Lore {
  facts: Fact[];
  byId: Map<string, Fact>;
  /** Cut facts that something still rests on. */
  cut: Entity[];
  /** Every pair in tension, once. */
  pairs: [Fact, Fact][];
}

const lorePointers = (e: Entity, key: string): string[] => [...new Set(asStrings(e[key]))].filter((x) => x !== e.id);

function weakness(id: string, index: BadgerIndex, live: Set<string>): string | undefined {
  const e = index.byId.get(id);
  if (!e) return 'does not exist';
  if (e.type !== 'lore') return undefined;
  if (e.status === 'cut') return 'has been cut';
  if (!live.has(id)) return 'is not in this branch';
  const c = asString(e.certainty);
  return c === 'established' ? undefined : c === 'proposed' ? 'is only proposed' : c === 'open' ? 'is still an open question' : 'has no certainty set';
}

export function readLore(visible: Entity[], index: BadgerIndex): Lore {
  const live = visible.filter((e) => e.status !== 'cut');
  const ids = new Set(live.map((e) => e.id));
  const supports = new Map<string, string[]>();
  const tensions = new Map<string, Set<string>>();
  const against = (a: string, b: string) => { const s = tensions.get(a); if (s) s.add(b); else tensions.set(a, new Set([b])); };
  for (const e of live) {
    for (const on of lorePointers(e, 'dependsOn')) supports.set(on, [...(supports.get(on) ?? []), e.id]);
    for (const other of lorePointers(e, 'contradicts')) if (ids.has(other)) { against(e.id, other); against(other, e.id); }
  }
  const facts = live.map((e): Fact => {
    const restsOn = lorePointers(e, 'dependsOn');
    const reasoned = !isEmpty(e.rationale);
    return {
      id: e.id, e, category: asString(e.category), certainty: asString(e.certainty), visibility: asString(e.visibility),
      restsOn,
      supports: supports.get(e.id) ?? [],
      tensions: [...(tensions.get(e.id) ?? [])],
      evidence: asStrings(e.evidence),
      implications: asStrings(e.implications).filter((x) => x.trim()),
      weak: restsOn.flatMap((id) => { const why = weakness(id, index, ids); return why ? [{ id, name: asString(index.byId.get(id)?.name) || id, why }] : []; }),
      reasoned,
      bare: !reasoned && !restsOn.length,
    };
  });
  const byId = new Map(facts.map((f) => [f.id, f]));
  const pairs = facts.flatMap((f) => f.tensions.flatMap((t): [Fact, Fact][] => { const o = byId.get(t); return o && f.id < t ? [[f, o]] : []; }));
  const cut = [...supports.keys()].flatMap((id) => { const e = index.byId.get(id); return e?.type === 'lore' && e.status === 'cut' ? [e] : []; });
  return { facts, byId, cut, pairs };
}

export const isFirm = (f: Fact): boolean => f.e.status === 'solid' || f.e.status === 'locked';
export const hasProblem = (f: Fact): boolean => f.weak.length > 0 || f.tensions.length > 0 || f.certainty === 'open' || f.bare;
export const weakText = (f: Fact): string => f.weak.map((w) => `Rests on “${w.name}”, which ${w.why}`).join('. ');

/** Does `from` already rest on `to`, directly or through other facts? */
export function restsOnDeep(from: string, to: string, lore: Lore): boolean {
  const seen = new Set<string>();
  const queue = [from];
  for (let id = queue.pop(); id; id = queue.pop()) {
    for (const next of lore.byId.get(id)?.restsOn ?? []) {
      if (next === to) return true;
      if (!seen.has(next)) { seen.add(next); queue.push(next); }
    }
  }
  return false;
}

export function matchesFact(f: Fact, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const r = f.e.rationale;
  const text = [f.e.name, f.e.summary, f.e.body, ...f.implications, ...asStrings(f.e.tags), r ? JSON.stringify(r) : ''].join('\n').toLowerCase();
  return words.every((w) => text.includes(w));
}

// ───────────────────────── writing ─────────────────────────

type RefKey = 'dependsOn' | 'contradicts';
const list = (id: string, key: RefKey): string[] => asStrings(useBadger.getState().entities[id]?.[key]);
const store = (id: string, key: RefKey, ids: string[]) => patchEntity(id, { [key]: ids.length ? ids : null });
const nameOf = (id: string): string => asString(useBadger.getState().entities[id]?.name) || id;

const append = (id: string, key: RefKey, other: string): void => {
  const cur = list(id, key);
  if (id !== other && !cur.includes(other)) void store(id, key, [...cur, other]).catch(() => undefined);
};

export const addFoundation = (fact: string, on: string): void => append(fact, 'dependsOn', on);
export const addTension = (a: string, b: string): void => { if (!list(b, 'contradicts').includes(a)) append(a, 'contradicts', b); };

const said = (detail: string, undo: () => void) => toast('Removed', { icon: 'Unplug', detail, action: { label: 'Undo', run: undo } });

export function removeFoundation(fact: string, on: string): void {
  store(fact, 'dependsOn', list(fact, 'dependsOn').filter((x) => x !== on))
    .then(() => said(`${nameOf(fact)} rests on ${nameOf(on)}`, () => addFoundation(fact, on)))
    .catch(() => undefined);
}

/** The link may be written on either fact, or on both. */
export function removeTension(a: string, b: string): void {
  const on = ([[a, b], [b, a]] as const).filter(([x, y]) => list(x, 'contradicts').includes(y));
  if (!on.length) return;
  Promise.all(on.map(([x, y]) => store(x, 'contradicts', list(x, 'contradicts').filter((id) => id !== y))))
    .then(() => said(`${nameOf(a)} in tension with ${nameOf(b)}`, () => on.forEach(([x, y]) => append(x, 'contradicts', y))))
    .catch(() => undefined);
}

export const setField = (id: string, key: string, value: unknown): void => { void patchEntity(id, { [key]: value ?? null }).catch(() => undefined); };
