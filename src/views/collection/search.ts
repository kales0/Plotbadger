// Free-text search inside a collection, and where in an entry the match is. Pure.

import type { Entity } from '../../../shared/types.ts';
import type { CollectionDef, FieldDef } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';

const MENTION = /\[\[([a-z]+-[a-z0-9-]+)(?:\|([^\]]*))?\]\]/g;

/** Text as the author reads it: mentions as names, no markdown marks, one line. */
function readable(text: string, index: BadgerIndex): string {
  return text
    .replace(MENTION, (_, id: string, label?: string) => label?.trim() || asString(index.byId.get(id)?.name) || id)
    .replace(/(\*\*|__|~~|`)/g, '').replace(/\s+/g, ' ').trim();
}

const WRITTEN: FieldDef['type'][] = ['text', 'longtext', 'list', 'tags', 'objects'];

/** All written text of one property. References and choices are left out: they have filters of their own. */
export function textOf(e: Entity, key: string, field: FieldDef | undefined, index: BadgerIndex): string {
  const value = e[key];
  if (field?.type === 'objects') {
    const cells = (field.fields ?? []).filter((f) => WRITTEN.includes(f.type));
    return readable(asRows(value).map((row) => cells.map((f) => asStrings(row[f.key]).join(' ')).filter(Boolean).join(' · ')).join(' · '), index);
  }
  return readable(asStrings(value).join(' · ') || asString(value), index);
}

export interface SearchText { label: string; text: string; lower: string }

/** Every piece of text in an entry with the label it is found under. Name and summary come first. */
export function searchTexts(e: Entity, def: CollectionDef, index: BadgerIndex): SearchText[] {
  const out: SearchText[] = [];
  const add = (label: string, text: string) => { if (text) out.push({ label, text, lower: text.toLowerCase() }); };
  add('Name', asString(e.name));
  add(def.summaryLabel ?? 'Summary', textOf(e, 'summary', undefined, index));
  for (const f of def.fields) if (WRITTEN.includes(f.type)) add(f.label, textOf(e, f.key, f, index));
  add(def.bodyLabel ?? 'Body', textOf(e, 'body', undefined, index));
  add('Tags', asStrings(e.tags).join(' · '));
  const r = e.rationale;
  if (r && typeof r === 'object') add('Reasoning', readable([asString(r.seed), ...asRows(r.chain).map((s) => asString(s.text))].filter(Boolean).join(' · '), index));
  add('Notes', readable(asRows(e.notes).map((n) => asString(n.text)).filter(Boolean).join(' · '), index));
  add('Images', asRows(e.images).map((x) => asString(x.caption)).filter(Boolean).join(' · '));
  return out;
}

export const wordsOf = (query: string): string[] => [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];

export interface Snippet { label: string; text: string }

/** null = no match. Every word must appear somewhere. The snippet is set when a word is only found outside name and summary. */
export function matchEntry(texts: SearchText[], words: string[]): { snippet?: Snippet } | null {
  let snippet: Snippet | undefined;
  for (const w of words) {
    const hit = texts.find((t) => t.lower.includes(w));
    if (!hit) return null;
    if (snippet || texts.indexOf(hit) < 2) continue;
    const at = hit.lower.indexOf(w);
    const from = Math.max(0, at - 50);
    const start = from ? hit.text.indexOf(' ', from) + 1 || from : 0;
    const text = hit.text.slice(start > at ? from : start, at + w.length + 90);
    snippet = { label: hit.label, text: `${start ? '…' : ''}${text}${at + w.length + 90 < hit.text.length ? '…' : ''}` };
  }
  return { snippet };
}
