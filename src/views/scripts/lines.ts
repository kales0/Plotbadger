// The kinds of script line, and counting.

import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { Hue } from '../../../shared/types.ts';
import { plainText } from '../../lib/markdown.ts';
import { useBadger } from '../../lib/store.ts';
import { asRows, asString } from '../../lib/util.ts';

export interface LineKind { value: string; label: string; hue: Hue; placeholder: string }

const PLACEHOLDERS: Record<string, string> = {
  narration: 'Narration', commentary: 'What the protagonist thinks', dialogue: 'What is said', direction: 'What happens', camera: 'What the camera does', choice: 'What the player can choose',
};

export const LINE_KINDS: LineKind[] = (COLLECTION_BY_KEY.scripts.fields.find((f) => f.key === 'lines')?.fields?.find((f) => f.key === 'kind')?.options ?? [])
  .map((o) => ({ value: o.value, label: o.label, hue: o.hue ?? 'slate', placeholder: PLACEHOLDERS[o.value] ?? 'Text' }));

export function lineKind(value: unknown): LineKind {
  const v = asString(value) || 'narration';
  return LINE_KINDS.find((k) => k.value === v) ?? { value: v, label: v, hue: 'slate', placeholder: 'Text' };
}

export function nextKind(value: unknown, step: 1 | -1): string {
  const at = LINE_KINDS.findIndex((k) => k.value === lineKind(value).value);
  return LINE_KINDS[(at + step + LINE_KINDS.length) % LINE_KINDS.length]?.value ?? 'narration';
}

const find = (id: string) => useBadger.getState().entities[id];
export const lineText = (row: Record<string, unknown>): string => plainText(row.text, find);

/** Lines with something in them, and their words. */
export function measure(lines: unknown): { lines: number; words: number } {
  const texts = asRows(lines).map(lineText).filter(Boolean);
  return { lines: texts.length, words: texts.reduce((n, t) => n + t.split(/\s+/).length, 0) };
}
