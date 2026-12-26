// The review queue: marks turned into rows and filtered. Grouping is in groups.ts. Pure functions.

import type { CollectionKey, Entity, Hue, ReviewMark } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, collectionOfId } from '../../../shared/schema.ts';
import { cleanTask, isRecord } from '../../../shared/validate.ts';
import { fieldText } from '../../entity/index.ts';
import { plainText } from '../../lib/markdown.ts';
import { asRows, asString, asStrings, matchScore } from '../../lib/util.ts';
import { blank, changedParts, diffList } from './fields.ts';
import type { Lookup, Part } from './fields.ts';

export type ChangeKind = ReviewMark['kind'];

export const KINDS: { value: ChangeKind; label: string; hue: Hue }[] = [
  { value: 'created', label: 'New', hue: 'mint' },
  { value: 'updated', label: 'Changed', hue: 'sky' },
  { value: 'deleted', label: 'Removed', hue: 'coral' },
];

export interface QueueItem {
  id: string;
  kind: ChangeKind;
  type: CollectionKey | undefined;
  name: string;
  by: string;
  at: string;
  /** What the agent said it was doing. */
  task?: string;
  /** The change in a line or two of plain text. */
  gist: string;
}

const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function gistOf(part: Part, type: CollectionKey | undefined, before: Entity, after: Entity, find: Lookup): string {
  const { def } = part;
  const [a, b] = [part.read(before), part.read(after)];
  if (def.key === 'pos') return 'moved on the canvas';
  if (def.key === 'images') return 'Images changed';
  const say = (v: unknown) => clip(plainText(fieldText(type, def.key, v, find), find), 90);
  if (def.type === 'refs' || def.type === 'tags') {
    const [x, y] = [asStrings(a), asStrings(b)];
    const added = y.filter((v) => !x.includes(v));
    const removed = x.filter((v) => !y.includes(v));
    return [`${def.label}:`, added.length > 0 && `added ${say(added)}`, added.length > 0 && removed.length > 0 && 'and', removed.length > 0 && `removed ${say(removed)}`, !added.length && !removed.length && 'reordered'].filter(Boolean).join(' ');
  }
  if ((def.type === 'list' || def.type === 'objects') && Array.isArray(a) && Array.isArray(b)) {
    const steps = diffList<unknown>(a, b);
    const n = (op: string) => steps.filter((s) => s.op === op).length;
    const told = [[n('add'), 'added'], [n('edit'), 'changed'], [n('del'), 'removed']].filter(([count]) => count).map(([count, verb]) => `${count} ${verb}`).join(', ');
    return `${def.label}: ${told || 'reordered'}`;
  }
  if (blank(b)) return `${def.label} removed`;
  if (def.type === 'objects') return `${def.label}: ${asRows(b).length} added`;
  if (def.type === 'longtext' || def.type === 'list') return blank(a) ? `${def.label} added: ${say(b)}` : `${def.label} rewritten`;
  return blank(a) ? `${def.label}: ${say(b)}` : `${def.label}: ${say(a)} → ${say(b)}`;
}

/** Every unreviewed change, newest first. */
export function buildQueue(review: Record<string, ReviewMark>, entities: Record<string, Entity>): QueueItem[] {
  const find: Lookup = (id) => entities[id];
  return Object.entries(review).filter(([, mark]) => isRecord(mark)).map(([id, mark]): QueueItem => {
    const now = mark.kind === 'deleted' ? undefined : entities[id];
    const shown = now ?? mark.baseline;
    const type = shown && COLLECTION_BY_KEY[shown.type] ? shown.type : collectionOfId(id)?.key;
    const gist = mark.kind === 'updated' && mark.baseline && now
      ? changedParts(type, mark.baseline, now, asStrings(mark.fields)).map((p) => gistOf(p, type, mark.baseline as Entity, now, find)).join(' · ')
      : plainText(shown?.summary || shown?.body, find);
    return { id, kind: mark.kind, type, name: asString(shown?.name) || id, by: asString(mark.by) || 'agent', at: asString(mark.at), task: cleanTask(mark.task), gist: clip(gist, 320) };
  }).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : 1));
}

export interface QueueFilter { who: string[]; type: string[]; kind: string[] }

export const matches = (x: QueueItem, f: QueueFilter, query: string): boolean =>
  (!f.who.length || f.who.includes(x.by)) && (!f.type.length || f.type.includes(x.type ?? '')) && (!f.kind.length || f.kind.includes(x.kind))
  && (!query.trim() || matchScore(query, x.name) > 0 || x.gist.toLowerCase().includes(query.trim().toLowerCase()));
