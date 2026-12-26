// Agents write JSON by hand, so a base field can have the wrong shape ("branches": "br-a"). The index
// and many views iterate these fields; one bad file must not take the whole app down. This fixes the
// in-memory copy only: files change field by field, so the odd value stays on disk until edited.

import type { Entity } from '../../shared/types.ts';
import { asRows, asString, asStrings } from './util.ts';

const STRINGS = ['tags', 'branches'] as const;
const ROWS = ['links', 'images', 'urls', 'notes'] as const;
const TEXTS = ['name', 'summary', 'body', 'status'] as const;

const isRow = (x: unknown) => x !== null && typeof x === 'object' && !Array.isArray(x);

/** The same object when it is well-formed, otherwise a copy with coerced base fields. */
export function repairEntity(e: Entity): Entity {
  const raw = e as Record<string, unknown>;
  const fix: Record<string, unknown> = {};
  for (const k of STRINGS) {
    const v = raw[k];
    if (v !== undefined && !(Array.isArray(v) && v.every((x) => typeof x === 'string'))) fix[k] = asStrings(v);
  }
  for (const k of ROWS) {
    const v = raw[k];
    if (v !== undefined && !(Array.isArray(v) && v.every(isRow))) fix[k] = asRows(v);
  }
  if (Array.isArray(raw.links) && raw.links.some((l) => isRow(l) && typeof l.to !== 'string')) fix.links = asRows(raw.links).filter((l) => typeof l.to === 'string');
  for (const k of TEXTS) if (raw[k] !== undefined && typeof raw[k] !== 'string') fix[k] = asString(raw[k]);
  if (typeof raw.name !== 'string' && !fix.name) fix.name = e.id;
  const r = raw.rationale;
  if (r !== undefined && (!isRow(r) || ((r as Record<string, unknown>).chain !== undefined && !(Array.isArray((r as Record<string, unknown>).chain) && ((r as Record<string, unknown>).chain as unknown[]).every(isRow))))) {
    fix.rationale = isRow(r) ? { ...(r as object), chain: asRows((r as Record<string, unknown>).chain) } : typeof r === 'string' ? { seed: r } : undefined;
  }
  if (Object.keys(fix).length === 0) return e;
  const next = { ...raw, ...fix };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  return next as Entity;
}
