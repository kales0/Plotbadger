// Plotbadger — the choices of a select field. A closed field has the options in the schema and nothing else.
// An open one (`open: true`) also takes any text; text in use on one entry is a choice on the others.
// Nothing is registered: a value stops being a choice when the last entry using it changes. Pure.

import type { CollectionKey, Entity } from './types.ts';
import { COLLECTIONS } from './schema.ts';
import type { FieldDef, FieldOption } from './schema.ts';
import type { BadgerIndex } from './graph.ts';

const NONE: FieldOption[] = [];

/** Where a field of the schema lives: its collection and, for a sub-field, the key of its rows. */
const HOME = new Map<FieldDef, { type: CollectionKey; rows?: string }>(COLLECTIONS.flatMap((c) => c.fields.flatMap((f) => [
  [f, { type: c.key }] as const,
  ...(f.fields ?? []).map((sub) => [sub, { type: c.key, rows: f.key }] as const),
])));

/** The text entries hold in an open field that is not one of its options: distinct, sorted. */
export function customValues(def: FieldDef, entities: Iterable<Entity>): string[] {
  const home = HOME.get(def);
  if (!def.open || !home) return [];
  const known = new Set(def.options?.map((o) => o.value));
  const found = new Set<string>();
  for (const e of entities) {
    if (e.type !== home.type) continue;
    const rows = home.rows === undefined ? [e] : e[home.rows];
    if (!Array.isArray(rows)) continue;
    for (const row of rows as unknown[]) {
      const value = row && typeof row === 'object' ? (row as Record<string, unknown>)[def.key] : undefined;
      if (typeof value === 'string' && value.trim() && !known.has(value)) found.add(value);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

/** The options of the schema, then the custom values. */
export function fieldOptions(def: FieldDef, custom: string[]): FieldOption[] {
  if (!custom.length) return def.options ?? NONE;
  return [...(def.options ?? NONE), ...custom.map((value): FieldOption => ({ value, label: value.trim(), hue: 'slate' }))];
}

const cache = new WeakMap<BadgerIndex, Map<FieldDef, FieldOption[]>>();
const last = new Map<FieldDef, FieldOption[]>();

/** Every choice a field has in a project, all branches included. The same array until the choices change. */
export function optionsIn(def: FieldDef, index: BadgerIndex): FieldOption[] {
  const home = HOME.get(def);
  if (!def.open || !home) return def.options ?? NONE;
  let byField = cache.get(index);
  if (!byField) cache.set(index, (byField = new Map()));
  let options = byField.get(def);
  if (!options) {
    options = fieldOptions(def, customValues(def, index.byType[home.type] ?? []));
    const before = last.get(def);
    if (before && before.length === options.length && before.every((o, i) => o.value === options![i].value)) options = before;
    last.set(def, options);
    byField.set(def, options);
  }
  return options;
}

/** What to store for typed text: the choice it names, whatever the case, else the text itself. '' for blank text. */
export function matchOption(options: FieldOption[], text: string): string {
  const typed = text.trim();
  const low = typed.toLowerCase();
  // The options of the schema come first, so they win over a custom value that reads the same.
  return options.find((o) => o.value.trim().toLowerCase() === low || o.label.toLowerCase() === low)?.value ?? typed;
}

/** A select value as people read it: the label of an option, else the value itself. */
export function optionLabel(def: FieldDef, value: unknown): string {
  const option = def.options?.find((o) => o.value === value);
  if (option) return option.label;
  return typeof value === 'string' ? value.trim() : value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
}
