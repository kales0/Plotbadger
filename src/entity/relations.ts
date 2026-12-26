// What an entry is connected to, and how, in plain words. Pure.

import type { CollectionKey, Entity } from '../../shared/types.ts';
import { COLLECTIONS } from '../../shared/schema.ts';
import type { BadgerIndex, RefEdge } from '../../shared/graph.ts';

/**
 * Relation verb -> how to describe the *other* entry in a list headed by this one:
 * [when this entry points at it, when it points at this entry]. "Anna · appears in this".
 */
const PHRASES: Record<string, [string, string]> = {
  'in act': ['is the act this is in', 'is in this act'],
  'part of': ['contains this', 'is part of this'],
  'leads to': ['comes after this', 'leads to this'],
  requires: ['is needed for this', 'needs this'],
  'takes place at': ['is where this takes place', 'takes place here'],
  features: ['appears in this', 'features this'],
  'uses item': ['is used in this', 'uses this'],
  'contains puzzle': ['is a puzzle in this', 'contains this'],
  'plants clue': ['is planted here', 'plants this'],
  reveals: ['is revealed here', 'reveals this'],
  expresses: ['is a theme of this', 'expresses this'],
  opens: ['opens up here', 'opens this'],
  closes: ['closes here', 'closes this'],
  'forked from': ['is what this was forked from', 'was forked from this'],
  'diverges after': ['is the last beat shared before this', 'diverges after this'],
  'script for': ['is the beat this script is for', 'is a script for this'],
  'set at': ['is where this is set', 'is set here'],
  'spoken by': ['speaks in this', 'has lines spoken by this character'],
  'belongs to': ['has this as a member', 'belongs to this'],
  'found at': ['is where this is found', 'is found here'],
  'relates to': ['has a relationship with this', 'has a relationship with this'],
  controls: ['is controlled by this', 'controls this'],
  inside: ['contains this', 'is inside this'],
  'connects to': ['can be reached from here', 'leads here'],
  hosts: ['is here', 'is where this character is'],
  'held by': ['holds this', 'is held by this character'],
  'obtained in': ['is where this is obtained', 'is obtained here'],
  'used in': ['uses this', 'is used here'],
  'combines with': ['combines with this', 'combines with this'],
  'located at': ['is where this is', 'is located here'],
  'part of beat': ['is the beat this belongs to', 'is part of this beat'],
  unlocks: ['is unlocked by this', 'unlocks this'],
  'conversation with': ['is who this conversation is with', 'is a conversation with this character'],
  'available from': ['is when this becomes available', 'becomes available here'],
  'available until': ['is when this stops being available', 'stops being available here'],
  gives: ['is given in this', 'gives this'],
  'opens in': ['is where this opens', 'opens here'],
  'resolved in': ['is where this is resolved', 'is resolved here'],
  victim: ['is a victim in this', 'has this character as a victim'],
  'brought by': ['brought this', 'was brought by this'],
  responsible: ['is responsible for this', 'is the doing of this'],
  suspect: ['is a suspect in this', 'has this as a suspect'],
  hides: ['is a secret in this', 'hides this'],
  'needs evidence': ['is key evidence for this', 'needs this as evidence'],
  'kept by': ['keeps this', 'is kept by this'],
  'known to': ['knows this', 'is known to this'],
  'revealed in': ['is where this is revealed', 'is revealed here'],
  'points to': ['is what this points to', 'points to this'],
  'carried by': ['carries this', 'is carried by this'],
  'comes from': ['is the source of this', 'comes from this'],
  'deduced from': ['is what this is deduced from', 'is deduced from this'],
  contradicts: ['is contradicted by this', 'contradicts this'],
  'rests on': ['is what this rests on', 'rests on this'],
  'shown by': ['shows this', 'is shown here'],
  involves: ['is involved in this', 'involves this'],
  'happened at': ['is where this happened', 'happened here'],
  'learned in': ['is where the player learns this', 'is learned here'],
  'related to': ['is related to this', 'is related to this'],
  'expressed in': ['expresses this', 'is expressed here'],
  names: ['is what this names', 'is a name for this'],
  inspires: ['is inspired by this', 'inspires this'],
  'explored in': ['explores this', 'is explored here'],
  blocks: ['is blocked by this', 'blocks this'],
  'blocked by': ['blocks this', 'is blocked by this'],
  about: ['is what this is about', 'is about this'],
  became: ['came from this', 'became this'],
  'in branch': ['is a branch this is in', 'is in this branch'],
  mentions: ['is mentioned here', 'mentions this'],
  motivates: ['is motivated by this', 'motivates this'],
  causes: ['is caused by this', 'causes this'],
  enables: ['is enabled by this', 'enables this'],
  supports: ['is supported by this', 'supports this'],
  foreshadows: ['is foreshadowed by this', 'foreshadows this'],
  'pays off': ['is paid off by this', 'pays this off'],
  mirrors: ['is mirrored by this', 'mirrors this'],
  contrasts: ['contrasts with this', 'contrasts with this'],
  'inspired by': ['inspired this', 'is inspired by this'],
};

/** Free-form verbs (written by hand on a link) fall back to a sentence built around the verb itself. */
export function relationPhrase(edge: RefEdge, from: 'this' | 'other'): string {
  const rel = String(edge.rel);
  const known = Object.hasOwn(PHRASES, rel) ? PHRASES[rel] : undefined;
  if (known) return known[from === 'this' ? 0 : 1];
  const verb = / (by|in|at|from|to|with|of)$/.test(rel) && !/^\w+s\b/.test(rel) ? `is ${rel}` : rel;
  return from === 'this' ? `this ${verb} it` : `${verb} this`;
}

export interface Connection { id: string; phrases: string[] }
export interface ConnectionGroup { type: CollectionKey; items: Connection[] }

const NAV_ORDER = new Map(COLLECTIONS.map((c, i) => [c.key, i]));
/** Lore says what is true about an entry, so it is read before the rest. */
const place = (type: CollectionKey): number => (type === 'lore' ? -1 : NAV_ORDER.get(type) ?? 99);
const nameOf = (e: Entity | undefined): string => (typeof e?.name === 'string' ? e.name : '');

export interface ConnectionOptions {
  /** Only what points at this entry; leaves out what its own fields, links and text name. */
  incomingOnly?: boolean;
  /** Entries to leave out. */
  except?: Iterable<string>;
}

/** Every entry connected to `id`, once each, grouped by collection, lore first. An entry's own branches are left out. */
export function connectionGroups(id: string, index: BadgerIndex, { incomingOnly, except }: ConnectionOptions = {}): ConnectionGroup[] {
  const found = new Map<string, { phrases: Set<string>; mention: string }>();
  const out = new Set(except);
  const add = (other: string, edge: RefEdge, from: 'this' | 'other') => {
    if (!index.byId.has(other) || out.has(other)) return;
    let c = found.get(other);
    if (!c) found.set(other, (c = { phrases: new Set(), mention: '' }));
    // A mention adds nothing when there is a real connection as well.
    if (edge.via === 'mention') { c.mention ||= relationPhrase(edge, from); return; }
    const note = typeof edge.note === 'string' && edge.note.trim() ? ` (${edge.note.trim()})` : '';
    c.phrases.add(relationPhrase(edge, from) + note);
  };
  if (!incomingOnly) for (const e of index.out.get(id) ?? []) if (e.field !== 'branches') add(e.to, e, 'this');
  for (const e of index.in.get(id) ?? []) add(e.from, e, 'other');

  const groups = new Map<CollectionKey, Connection[]>();
  for (const [other, c] of found) {
    const type = index.byId.get(other)?.type;
    if (!type) continue;
    const item = { id: other, phrases: c.phrases.size ? [...c.phrases] : [c.mention] };
    const list = groups.get(type);
    if (list) list.push(item);
    else groups.set(type, [item]);
  }
  return [...groups]
    .sort((a, b) => place(a[0]) - place(b[0]))
    .map(([type, items]) => ({
      type,
      items: items.sort((a, b) => nameOf(index.byId.get(a.id)).localeCompare(nameOf(index.byId.get(b.id)), undefined, { numeric: true })),
    }));
}

export const countConnections = (groups: ConnectionGroup[]): number => groups.reduce((n, g) => n + g.items.length, 0);
