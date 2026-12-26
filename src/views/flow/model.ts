// Reading the plot: which beats are on this level, the lines between them, and what they use.
// Pure functions over store data; nothing here writes.

import type { Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldOption } from '../../../shared/schema.ts';
import { branchLineage } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { asNumber, asString, asStrings } from '../../lib/util.ts';

export type Weight = 'core' | 'major' | 'minor' | 'gap';
export type LineKind = 'then' | 'causes' | 'option' | 'requires' | 'payoff';

const beatField = (key: string) => COLLECTION_BY_KEY.beats.fields.find((f) => f.key === key);
export const WEIGHTS: FieldOption[] = beatField('weight')?.options ?? [];
export const LINE_KINDS: FieldOption[] = beatField('next')?.fields?.find((f) => f.key === 'kind')?.options ?? [];

export const LINE_LOOK: Record<LineKind, { line: 'solid' | 'dashed' | 'dotted' | 'strong'; hue?: Hue }> = {
  then: { line: 'solid' },
  causes: { line: 'strong' },
  option: { line: 'dashed' },
  requires: { line: 'dotted' },
  payoff: { line: 'solid', hue: 'teal' },
};

/** A beat with no weight yet is shown with its summary, like a major one. */
export function weightOf(beat: Entity): Weight {
  const w = beat.weight;
  return w === 'core' || w === 'minor' || w === 'gap' ? w : 'major';
}

/** Card size in rem before the browser has measured it. */
export function estimateSize(weight: Weight, hasImage = false): { w: number; h: number } {
  if (weight === 'core') return { w: 20, h: hasImage ? 17 : 10 };
  if (weight === 'major') return { w: 15, h: 7 };
  if (weight === 'gap') return { w: 13, h: 5 };
  return { w: 12, h: 2.75 };
}

/** Why something steps back: hard = filtered out, focus = not in the story focus, soft = not on the selected beat's path. */
export type Dim = 'soft' | 'focus' | 'hard';
export const dimClass = (dim: Dim | undefined): string | undefined => dim && { soft: 'is-soft', focus: 'is-unfocused', hard: 'is-dim' }[dim];

// ───────────────────────── lines ─────────────────────────

/** One row of a beat's `next`. `nth` tells apart several lines between the same two beats. */
export interface Line { id: string; from: string; to: string; nth: number; kind: LineKind; label: string }

type Row = Record<string, unknown>;
const isRow = (x: unknown): x is Row => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The raw `next` list, junk included, so that writing it back never loses anything. */
export const nextRows = (beat: Entity | undefined): unknown[] => (Array.isArray(beat?.next) ? beat.next : []);

export const lineId = (from: string, to: string, nth = 0): string => `${from}>${to}#${nth}`;

export function linesOf(beat: Entity): Line[] {
  const seen = new Map<string, number>();
  const out: Line[] = [];
  for (const row of nextRows(beat)) {
    if (!isRow(row) || typeof row.to !== 'string' || !row.to || row.to === beat.id) continue;
    const nth = seen.get(row.to) ?? 0;
    seen.set(row.to, nth + 1);
    const kind = typeof row.kind === 'string' && row.kind in LINE_LOOK ? (row.kind as LineKind) : 'then';
    out.push({ id: lineId(beat.id, row.to, nth), from: beat.id, to: row.to, nth, kind, label: asString(row.label) });
  }
  return out;
}

/** Position of a line in the raw `next` list, or -1 when it has gone since it was drawn. */
export function rowIndex(beat: Entity | undefined, line: Pick<Line, 'to' | 'nth'>): number {
  let n = 0;
  return nextRows(beat).findIndex((row) => isRow(row) && row.to === line.to && n++ === line.nth);
}

/** Everything that leads to a beat and everything that follows from it, along the lines. */
export function tracePath(id: string, lines: Line[]): { up: Set<string>; down: Set<string> } {
  const walk = (from: 'from' | 'to', to: 'from' | 'to') => {
    const seen = new Set([id]);
    const queue = [id];
    for (let cur = queue.pop(); cur; cur = queue.pop()) {
      for (const l of lines) if (l[from] === cur && !seen.has(l[to])) { seen.add(l[to]); queue.push(l[to]); }
    }
    return seen;
  };
  return { up: walk('to', 'from'), down: walk('from', 'to') };
}

// ───────────────────────── levels ─────────────────────────

/** The beat this one is a moment of, or '' for the top level (also when the reference is broken or circular). */
export function parentOf(beat: Entity, index: BadgerIndex): string {
  const parent = asString(beat.parent);
  if (index.byId.get(parent)?.type !== 'beats') return '';
  const seen = new Set<string>();
  for (let cur = parent; cur && !seen.has(cur); cur = asString(index.byId.get(cur)?.parent)) {
    if (cur === beat.id) return '';
    seen.add(cur);
  }
  return parent;
}

/** Beats from the top down to `id`, for the breadcrumb. */
export function trail(id: string, index: BadgerIndex): Entity[] {
  const out: Entity[] = [];
  let cur = index.byId.get(id);
  while (cur?.type === 'beats' && !out.includes(cur)) {
    out.unshift(cur);
    cur = index.byId.get(parentOf(cur, index));
  }
  return out;
}

export const actOf = (beat: Entity, index: BadgerIndex): string => {
  const act = asString(beat.act);
  return index.byId.get(act)?.type === 'acts' ? act : '';
};

export const byOrder = (a: Entity, b: Entity): number =>
  (asNumber(a.order) ?? Infinity) - (asNumber(b.order) ?? Infinity) || asString(a.name).localeCompare(asString(b.name)) || (a.id < b.id ? -1 : 1);

/** Order value directly after `after` among its siblings. Undefined when they are not numbered. */
export function orderAfter(after: Entity | undefined, siblings: Entity[]): number | undefined {
  const at = after ? asNumber(after.order) : undefined;
  if (at === undefined) return undefined;
  const later = siblings.map((s) => asNumber(s.order)).filter((n): n is number => n !== undefined && n > at);
  return later.length ? Math.round(((at + Math.min(...later)) / 2) * 10000) / 10000 : Math.floor(at) + 1;
}

/** Order value at the end (or start) of a group of siblings. */
export function orderAtEdge(siblings: Entity[], edge: 'start' | 'end'): number | undefined {
  if (!siblings.length) return 1;
  const all = siblings.map((s) => asNumber(s.order)).filter((n): n is number => n !== undefined);
  if (!all.length) return undefined;
  return edge === 'end' ? Math.floor(Math.max(...all)) + 1 : Math.min(...all) - 1;
}

// ───────────────────────── branches ─────────────────────────

const HUES = new Set<string>(['lavender', 'peach', 'mint', 'butter', 'sky', 'rose', 'sage', 'lilac', 'coral', 'teal', 'sand', 'slate']);
export const branchHue = (branch: Entity | undefined): Hue => {
  const c = asString(branch?.color);
  return HUES.has(c) ? (c as Hue) : 'coral';
};

/** True when no version of the story contains both beats. */
export function differentBranches(a: Entity, b: Entity, index: BadgerIndex): boolean {
  const x = asStrings(a.branches);
  const y = asStrings(b.branches);
  if (!x.length || !y.length) return false;
  return !x.some((p) => y.some((q) => p === q || branchLineage(p, index).includes(q) || branchLineage(q, index).includes(p)));
}

// ───────────────────────── what a beat uses ─────────────────────────

export const USES = [
  { key: 'locations', type: 'locations' },
  { key: 'characters', type: 'characters' },
  { key: 'items', type: 'items' },
  { key: 'puzzles', type: 'puzzles' },
  { key: 'clues', type: 'clues' },
  { key: 'reveals', type: 'secrets' },
] as const;

export const usesEntry = (beatId: string, entryId: string, index: BadgerIndex): boolean =>
  (index.out.get(beatId) ?? []).some((e) => e.to === entryId && e.via === 'field');

export function matchesText(beat: Entity, query: string): boolean {
  const text = `${asString(beat.name)} ${asString(beat.summary)}`.toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}
