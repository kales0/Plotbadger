// Plotbadger — consistency checks. Pure; runs in the CLI and in the browser.
// Entries with status "cut" are out of the story, so they are ignored except as targets of live entries.

import type { Act, Beat, CheckIssue, CollectionKey, Entity, Project } from './types.ts';
import { COLLECTIONS, COLLECTION_BY_KEY } from './schema.ts';
import type { FieldDef } from './schema.ts';
import { buildIndex } from './graph.ts';
import { locationAccess } from './access.ts';
import { simulatePlaythrough } from './playthrough.ts';
import type { BadgerIndex, RefEdge } from './graph.ts';
import { isEmptyValue, isRecord } from './validate.ts';

type Severity = CheckIssue['severity'];

/** Every rule, in report order. `code` is stable; `title` is what people read. */
export const CHECK_RULES = {
  'broken-ref': ['error', 'Broken reference'],
  'broken-mention': ['warn', 'Mention of an unknown entry'],
  'wrong-ref-type': ['warn', 'Reference to the wrong kind of entry'],
  'unknown-option': ['warn', 'Value is not one of the options'],
  'cut-ref': ['info', 'Uses an entry that was cut'],
  'beat-no-act': ['warn', 'Beat is not in an act'],
  'beat-unreachable': ['warn', 'Nothing leads to this beat'],
  'beat-dead-end': ['info', 'Beat leads nowhere'],
  'beat-cycle': ['warn', 'Beats lead in a circle'],
  'secret-no-clue': ['warn', 'Secret has no clue'],
  'secret-no-reveal': ['warn', 'Secret is never revealed'],
  'clue-points-nowhere': ['warn', 'Clue points to nothing'],
  'clue-after-reveal': ['warn', 'Clue arrives after its secret is out'],
  'item-unused': ['info', 'Item is never used'],
  'item-unobtainable': ['warn', 'Item has no source'],
  'item-out-of-reach': ['warn', 'Item is needed before the player can reach it'],
  'beat-location-closed': ['warn', 'Beat takes place somewhere that stays locked'],
  'puzzle-item-unobtainable': ['error', 'Puzzle needs an item the player cannot get'],
  'puzzle-cycle': ['error', 'Puzzles depend on each other in a circle'],
  'puzzle-unlocks-nothing': ['warn', 'Puzzle unlocks nothing'],
  'character-no-drive': ['warn', 'Character has no want and no reasoning'],
  'faction-no-goal': ['warn', 'Faction has no goal'],
  'lore-contradiction': ['warn', 'Facts contradict each other'],
  'lore-rests-on-cut': ['warn', 'Fact rests on a cut fact'],
  'lore-rests-on-open': ['warn', 'Fact rests on an open question'],
  'event-order': ['error', 'Effect is dated before its cause'],
  'question-no-decision': ['warn', 'Decided question has no decision text'],
  'rejected-branch': ['warn', 'Entry belongs to a rejected branch'],
  'duplicate-name': ['warn', 'Duplicate name'],
  'location-unused': ['info', 'Location is never used by a beat'],
  'no-reasoning': ['info', 'Firm entry has no reasoning'],
} as const satisfies Record<string, readonly [Severity, string]>;

export type CheckCode = keyof typeof CHECK_RULES;

const SEVERITY_RANK: Record<Severity, number> = { error: 0, warn: 1, info: 2 };
const CODE_RANK = Object.fromEntries(Object.keys(CHECK_RULES).map((c, i) => [c, i]));

/** Collections whose entries are working material, not claims about the story that need arguing for. */
const NO_REASONING_NEEDED: CollectionKey[] = ['requests', 'ideas', 'inspirations', 'scripts'];

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' ? v : undefined);

/** Schema definition for an edge's field path ("next.to" → the "to" sub-field of "next"). */
function fieldAt(type: CollectionKey, path: string): FieldDef | undefined {
  const [first, second] = path.split('.');
  const def = COLLECTION_BY_KEY[type]?.fields.find((f) => f.key === first);
  return second ? def?.fields?.find((f) => f.key === second) : def;
}

/** Groups of nodes that can reach each other (Tarjan), each returned as one closed walk a → b → a. */
export function findCycles(nodes: string[], next: (id: string) => string[]): string[][] {
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const groups: string[][] = [];
  const visit = (id: string): void => {
    order.set(id, order.size);
    low.set(id, order.get(id)!);
    stack.push(id);
    onStack.add(id);
    for (const to of next(id)) {
      if (!order.has(to)) { visit(to); low.set(id, Math.min(low.get(id)!, low.get(to)!)); }
      else if (onStack.has(to)) low.set(id, Math.min(low.get(id)!, order.get(to)!));
    }
    if (low.get(id) !== order.get(id)) return;
    const group: string[] = [];
    let popped: string;
    do { popped = stack.pop()!; onStack.delete(popped); group.push(popped); } while (popped !== id);
    if (group.length > 1 || next(id).includes(id)) groups.push(group.reverse());
  };
  for (const id of nodes) if (!order.has(id)) visit(id);
  return groups.map((group) => shortestLoop(group, next));
}

/** Shortest walk from the group's first node back to itself, staying inside the group. */
function shortestLoop(group: string[], next: (id: string) => string[]): string[] {
  const start = group[0];
  const inside = new Set(group);
  const cameFrom = new Map<string, string>();
  const queue = [start];
  for (const cur of queue) {
    for (const to of next(cur)) {
      if (to === start) {
        const path = [cur];
        while (path[0] !== start) path.unshift(cameFrom.get(path[0])!);
        return path;
      }
      if (inside.has(to) && !cameFrom.has(to)) { cameFrom.set(to, cur); queue.push(to); }
    }
  }
  return group;
}

/** Where a beat sits in the telling: [act order, …ancestor orders, own order]. Undefined if any order is missing. */
export function beatPosition(beatId: string, index: BadgerIndex): number[] | undefined {
  const orders: number[] = [];
  const seen = new Set<string>();
  let beat = index.byId.get(beatId) as Beat | undefined;
  let act: string | undefined;
  while (beat && beat.type === 'beats' && !seen.has(beat.id)) {
    seen.add(beat.id);
    const order = num(beat.order);
    if (order === undefined) return undefined;
    orders.unshift(order);
    act = str(beat.act) ?? act;
    beat = str(beat.parent) ? (index.byId.get(beat.parent!) as Beat | undefined) : undefined;
  }
  const actOrder = act ? num((index.byId.get(act) as Act | undefined)?.order) : undefined;
  return actOrder === undefined || orders.length === 0 ? undefined : [actOrder, ...orders];
}

/** Negative / 0 / positive. A beat and a moment inside it compare as simultaneous (0). */
export function comparePositions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Two entries can exist in the same version of the story. */
function shareABranch(a: Entity, b: Entity): boolean {
  const own = a.branches ?? [];
  const other = b.branches ?? [];
  return !own.length || !other.length || own.some((x) => other.includes(x));
}

export function runChecks(entities: Entity[], _project: Project, index: BadgerIndex = buildIndex(entities)): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const add = (code: CheckCode, message: string, involved: string[]): void => {
    const [severity, title] = CHECK_RULES[code];
    issues.push({ severity, code, title, message, ids: involved });
  };
  const isLive = (id: string): boolean => { const e = index.byId.get(id); return !!e && e.status !== 'cut'; };
  const live = (type: CollectionKey): Entity[] => index.byType[type].filter((e) => e.status !== 'cut');
  const name = (id: string): string => (index.byId.has(id) ? `"${index.byId.get(id)!.name}"` : id);
  const incoming = (id: string, type: CollectionKey, field: string): RefEdge[] =>
    (index.in.get(id) ?? []).filter((x) => x.via === 'field' && x.field === field && isLive(x.from) && index.byId.get(x.from)!.type === type);

  const all = entities.filter((e) => e.status !== 'cut');
  for (const e of all) checkReferences(e);
  checkBeats();
  checkMystery();
  checkItemsAndPuzzles();
  checkAccess();
  checkWorld();
  checkWorkshop();
  checkGeneral();

  return issues.sort((a, b) =>
    SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || CODE_RANK[a.code] - CODE_RANK[b.code] || a.ids[0].localeCompare(b.ids[0]));

  function checkReferences(e: Entity): void {
    for (const edge of index.out.get(e.id) ?? []) {
      const target = index.byId.get(edge.to);
      if (!target) {
        const where = edge.field ? ` in "${edge.field}"` : ' in its links';
        if (edge.via === 'mention') add('broken-mention', `${name(e.id)} mentions [[${edge.to}]]${where}, which does not exist`, [e.id, edge.to]);
        else add('broken-ref', `${name(e.id)} refers to ${edge.to}${where}, which does not exist`, [e.id, edge.to]);
        continue;
      }
      if (edge.via !== 'field' || !edge.field) continue;
      const allowed = edge.field === 'branches' ? (['branches'] as CollectionKey[]) : fieldAt(e.type, edge.field)?.to;
      if (allowed && allowed !== 'any' && !allowed.includes(target.type)) {
        add('wrong-ref-type', `${name(e.id)} has ${edge.to} in "${edge.field}", which expects ${allowed.join(' or ')}`, [e.id, edge.to]);
      }
      // Lore dependencies on cut facts have their own rule; a contradiction with a cut fact is resolved.
      if (target.status === 'cut' && edge.field !== 'dependsOn' && edge.field !== 'contradicts') {
        add('cut-ref', `${name(e.id)} still uses ${name(edge.to)} in "${edge.field}", but that entry is cut`, [e.id, edge.to]);
      }
    }
    for (const def of COLLECTION_BY_KEY[e.type].fields) {
      const values: [FieldDef, unknown, string][] = def.type === 'objects' && Array.isArray(e[def.key])
        ? (e[def.key] as unknown[]).filter(isRecord).flatMap((row) => (def.fields ?? []).map((sub): [FieldDef, unknown, string] => [sub, row[sub.key], `${def.key}.${sub.key}`]))
        : [[def, e[def.key], def.key]];
      for (const [d, value, path] of values) {
        if (d.type === 'select' && !d.open && str(value) && !d.options?.some((x) => x.value === value)) {
          add('unknown-option', `${name(e.id)} has "${path}" set to "${value}"; options are ${d.options?.map((x) => x.value).join(', ')}`, [e.id]);
        }
      }
    }
  }

  function checkBeats(): void {
    const beats = live('beats') as Beat[];
    const actOf = (b: Beat): string | undefined => {
      const seen = new Set<string>();
      let cur: Beat | undefined = b;
      while (cur && !seen.has(cur.id)) {
        if (str(cur.act)) return cur.act;
        seen.add(cur.id);
        cur = str(cur.parent) ? (index.byId.get(cur.parent!) as Beat | undefined) : undefined;
      }
      return undefined;
    };
    const targets = (b: Beat): string[] =>
      (Array.isArray(b.next) ? b.next : []).filter((n) => str(n?.to) && isLive(n.to)).map((n) => n.to);

    // Siblings: beats that share a parent (or act) and the same set of branches.
    const siblings = new Map<string, Beat[]>();
    const groupOf = (b: Beat): string => `${str(b.parent) ?? actOf(b) ?? ''}|${[...(b.branches ?? [])].sort().join()}`;
    for (const b of beats) siblings.set(groupOf(b), [...(siblings.get(groupOf(b)) ?? []), b]);
    for (const list of siblings.values()) list.sort((a, b) => (num(a.order) ?? Infinity) - (num(b.order) ?? Infinity) || a.name.localeCompare(b.name));

    // Acts without beats do not count, or the current ending would be reported until every act is filled.
    const lastActOrder = Math.max(...beats.map((b) => num(index.byId.get(actOf(b) ?? '')?.order) ?? -Infinity));
    const reached = new Set(beats.flatMap(targets));
    for (const b of beats) {
      const act = actOf(b);
      const group = siblings.get(groupOf(b))!;
      if (!act) add('beat-no-act', `${name(b.id)} has no act${b.parent ? ' (and neither does the beat it is part of)' : ''}`, [b.id]);
      if (!reached.has(b.id) && group[0] !== b) {
        add('beat-unreachable', `No beat leads to ${name(b.id)}, and it is not the first beat of ${b.parent ? name(b.parent) : act ? name(act) : 'the story'}`, [b.id]);
      }
      const inLastAct = !!act && num(index.byId.get(act)?.order) === lastActOrder;
      const endsItsGroup = group.at(-1) === b && (!!b.parent || inLastAct);
      if (targets(b).length === 0 && !endsItsGroup) add('beat-dead-end', `${name(b.id)} does not lead to any other beat`, [b.id]);
    }

    // "B requires A" is written as an edge from B back to A, so those edges are not forward flow.
    const flow = (id: string): string[] => {
      const next = (index.byId.get(id) as Beat).next;
      return (Array.isArray(next) ? next : []).filter((n) => str(n?.to) && n.kind !== 'requires' && isLive(n.to) && index.byId.get(n.to)!.type === 'beats').map((n) => n.to);
    };
    for (const loop of findCycles(beats.map((b) => b.id), flow)) {
      add('beat-cycle', `${[...loop, loop[0]].map(name).join(' → ')}`, loop);
    }
  }

  function checkMystery(): void {
    const earliest = (beatIds: string[]): { id: string; at: number[] } | undefined => beatIds
      .map((id) => ({ id, at: beatPosition(id, index) }))
      .filter((x): x is { id: string; at: number[] } => !!x.at)
      .sort((a, b) => comparePositions(a.at, b.at))[0];
    const revealBeats = (s: Entity): string[] =>
      str(s.revealBeat) ? [s.revealBeat as string] : incoming(s.id, 'beats', 'reveals').map((x) => x.from);

    for (const s of live('secrets')) {
      if (incoming(s.id, 'clues', 'pointsTo').length === 0) add('secret-no-clue', `No clue points to ${name(s.id)}`, [s.id]);
      if (revealBeats(s).length === 0) add('secret-no-reveal', `${name(s.id)} has no reveal beat, and no beat lists it as revealed`, [s.id]);
    }
    for (const c of live('clues')) {
      const targets = ids(c.pointsTo);
      if (targets.length === 0 && c.redHerring !== true) add('clue-points-nowhere', `${name(c.id)} points to no secret and is not marked as a red herring`, [c.id]);
      const found = earliest([...(str(c.beat) ? [c.beat as string] : []), ...incoming(c.id, 'beats', 'clues').map((x) => x.from)]);
      if (!found) continue;
      for (const id of targets) {
        const secret = index.byId.get(id);
        if (!secret || secret.status === 'cut' || !shareABranch(c, secret)) continue;
        const reveal = earliest(revealBeats(secret));
        if (reveal && comparePositions(found.at, reveal.at) > 0) {
          add('clue-after-reveal', `${name(c.id)} is first available in ${name(found.id)}, after ${name(id)} is revealed in ${name(reveal.id)}`, [c.id, id, found.id, reveal.id]);
        }
      }
    }
  }

  function checkItemsAndPuzzles(): void {
    const obtainable = (i: Entity): boolean =>
      !!(str(i.location) || str(i.holder) || str(i.obtainedIn)) || incoming(i.id, 'puzzles', 'unlocks').length > 0
      || incoming(i.id, 'dialogues', 'nodes.gives').length > 0;   // an NPC hands it over
    for (const i of live('items')) {
      const used = ids(i.usedIn).length > 0 || ids(i.combinesWith).length > 0
        || incoming(i.id, 'beats', 'items').length > 0 || incoming(i.id, 'puzzles', 'requiresItems').length > 0
        || incoming(i.id, 'items', 'combinesWith').length > 0 || incoming(i.id, 'clues', 'via').length > 0;
      // Flavor and optional items are there to be looked at; nothing has to use them.
      if (!used && i.role !== 'flavor' && i.role !== 'optional') {
        const hint = i.role === 'key' ? '' : '. If it is only there to inspect, set its story role to Flavor';
        add('item-unused', `No beat, puzzle, clue or item uses ${name(i.id)}${hint}`, [i.id]);
      }
      if (!obtainable(i)) add('item-unobtainable', `${name(i.id)} has no location, holder or beat where it is obtained`, [i.id]);
    }

    const puzzles = live('puzzles');
    // "A unlocks B" is the same dependency as "B requires A".
    const requires = (id: string): string[] => [...new Set([
      ...ids(index.byId.get(id)!.requiresPuzzles),
      ...incoming(id, 'puzzles', 'unlocks').map((x) => x.from),
    ])].filter((x) => isLive(x) && index.byId.get(x)!.type === 'puzzles');
    for (const p of puzzles) {
      for (const id of ids(p.requiresItems)) {
        const item = index.byId.get(id);
        if (item && item.type === 'items' && !obtainable(item)) {
          add('puzzle-item-unobtainable', `${name(p.id)} requires ${name(id)}, which has no location, holder or beat where it is obtained`, [p.id, id]);
        }
      }
      if (ids(p.unlocks).length === 0) add('puzzle-unlocks-nothing', `Solving ${name(p.id)} unlocks nothing`, [p.id]);
    }
    for (const loop of findCycles(puzzles.map((p) => p.id), requires)) {
      add('puzzle-cycle', `${[...loop, loop[0]].map(name).join(' requires ')}`, loop);
    }
  }

  /** A beat's own places, with everything inside them, are the only places the player can go to during it. */
  function checkAccess(): void {
    const branches = live('branches').filter((b) => b.state !== 'rejected').map((b) => b.id);
    const seen = new Set<string>();
    const once = (code: CheckCode, message: string, involved: string[]): void => {
      const key = `${code}|${involved.join('|')}`;
      if (!seen.has(key)) { seen.add(key); add(code, message, involved); }
    };
    for (const branch of branches.length ? branches : [null]) {
      const access = locationAccess(index, branch);
      if (!access.tracked) continue;
      const at = new Map(access.beats.map((b, i) => [b.id, i]));

      // A place of a beat that a puzzle unlocks or an exchange gives, and that is still locked when the beat ends.
      // A beat ends with the last of its moments that uses its places.
      const ends = new Map<string, { places: string[]; locked: string[] }>();
      for (const s of simulatePlaythrough(index, branch).beats) {
        if (s.places.length) ends.set(s.placesFrom ?? s.beat.id, { places: s.places, locked: s.lockedPlaces.map((l) => l.id) });
      }
      for (const [beatId, end] of ends) {
        for (const loc of end.places) {
          if (end.locked.includes(loc)) once('beat-location-closed', `${name(beatId)} takes place at ${name(loc)}, which stays locked for the whole beat`, [beatId, loc]);
        }
      }

      for (const i of live('items')) {
        const loc = str(i.location);
        if (!loc || !isLive(loc) || str(i.holder) || i.role === 'flavor' || incoming(i.id, 'dialogues', 'nodes.gives').length > 0) continue;
        const neededIn = [...new Set<string>([
          ...ids(i.usedIn),
          ...incoming(i.id, 'beats', 'items').map((x) => x.from),
          ...incoming(i.id, 'puzzles', 'requiresItems').map((x) => str(index.byId.get(x.from)?.beat)).filter((x): x is string => !!x),
        ])].filter((beatId) => at.has(beatId));
        const own = str(i.obtainedIn);
        if (own) {
          // With a beat of its own it lies in that beat's version of the place, so the place has to be one of that beat's places.
          const from = at.get(own);
          if (from === undefined) continue;
          const there = access.beats.some((b, k) => k >= from && (k === from || partOf(b.id, own)) && access.openAt.get(b.id)?.has(loc));
          if (!there) for (const beatId of neededIn) once('item-out-of-reach', `${name(i.id)} is needed in ${name(beatId)}, but it is obtained in ${name(own)} at ${name(loc)}, which is not one of that beat's places`, [i.id, beatId, loc]);
          continue;
        }
        const first = access.firstOpen.get(loc);
        for (const beatId of neededIn) {
          if (first === undefined) once('item-out-of-reach', `${name(i.id)} is needed in ${name(beatId)}, but it is at ${name(loc)}, which is in no beat`, [i.id, beatId, loc]);
          else if (at.get(first)! > at.get(beatId)!) once('item-out-of-reach', `${name(i.id)} is needed in ${name(beatId)}, but it is at ${name(loc)}, which is not part of the story until ${name(first)}`, [i.id, beatId, loc]);
        }
      }
    }

    /** The beat is a moment of that other beat, however far down. */
    function partOf(beatId: string, other: string): boolean {
      const up = new Set<string>();
      for (let cur = str(index.byId.get(beatId)?.parent); cur && !up.has(cur); cur = str(index.byId.get(cur)?.parent)) {
        if (cur === other) return true;
        up.add(cur);
      }
      return false;
    }
  }

  function checkWorld(): void {
    for (const c of live('characters')) {
      if (!str(c.want) && isEmptyValue(c.rationale)) add('character-no-drive', `${name(c.id)} has no "want" and no reasoning, so nothing explains what they do`, [c.id]);
    }
    for (const f of live('factions')) if (!str(f.goal)) add('faction-no-goal', `${name(f.id)} has no goal`, [f.id]);

    const pairs = new Set<string>();
    for (const l of live('lore')) {
      const linked = (l.links ?? []).filter((x) => x.rel === 'contradicts' && index.byId.get(x.to)?.type === 'lore').map((x) => x.to);
      for (const id of [...ids(l.contradicts), ...linked]) {
        const pair = [l.id, id].sort().join('|');
        if (!isLive(id) || id === l.id || pairs.has(pair)) continue;
        pairs.add(pair);
        add('lore-contradiction', `${name(l.id)} contradicts ${name(id)}. Cut one, or remove the link once they agree`, [l.id, id]);
      }
      for (const id of ids(l.dependsOn)) {
        const base = index.byId.get(id);
        if (base?.status === 'cut') add('lore-rests-on-cut', `${name(l.id)} rests on ${name(id)}, which is cut`, [l.id, id]);
        else if (base?.certainty === 'open') add('lore-rests-on-open', `${name(l.id)} rests on ${name(id)}, which is still an open question`, [l.id, id]);
      }
    }

    for (const e of live('events')) {
      for (const id of ids(e.causes)) {
        const effect = index.byId.get(id);
        if (effect?.type !== 'events' || effect.status === 'cut') continue;
        const [y1, y2, s1, s2] = [num(e.year), num(effect.year), num(e.sort), num(effect.sort)];
        if (y1 === undefined || y2 === undefined) continue;
        if (y2 < y1 || (y1 === y2 && s1 !== undefined && s2 !== undefined && s2 < s1)) {
          add('event-order', `${name(e.id)} (${y1}) leads to ${name(id)} (${y2}), which is dated earlier`, [e.id, id]);
        }
      }
    }

    // A building counts as used when a room inside it is.
    const used = new Set<string>();
    for (const b of live('beats')) for (const id of ids(b.locations)) {
      let cur: string | undefined = id;
      while (cur && !used.has(cur)) { used.add(cur); cur = str(index.byId.get(cur)?.parent); }
    }
    for (const l of live('locations')) if (!used.has(l.id)) add('location-unused', `No beat takes place at ${name(l.id)} or anywhere inside it`, [l.id]);
  }

  function checkWorkshop(): void {
    for (const q of live('questions')) {
      if (q.state === 'decided' && !str(q.decision)) add('question-no-decision', `${name(q.id)} is marked decided but does not say what was decided`, [q.id]);
    }
  }

  function checkGeneral(): void {
    for (const e of all) {
      if (e.type !== 'branches') for (const id of e.branches ?? []) {
        if (index.byId.get(id)?.state === 'rejected') add('rejected-branch', `${name(e.id)} is tagged with ${name(id)}, which was rejected`, [e.id, id]);
      }
      const firm = e.status === 'solid' || e.status === 'locked';
      if (firm && !NO_REASONING_NEEDED.includes(e.type) && isEmptyValue(e.rationale) && !str(e.because)) {
        add('no-reasoning', `${name(e.id)} is ${e.status} but nothing records why it is so`, [e.id]);
      }
    }
    for (const { key, singular } of COLLECTIONS) {
      const byName = new Map<string, Entity[]>();
      for (const e of live(key)) {
        const k = e.name.trim().toLowerCase();
        byName.set(k, [...(byName.get(k) ?? []), e]);
      }
      for (const group of byName.values()) {
        // Alternative versions of an entry in separate branches may share a name.
        const clash = group.filter((e) => group.some((other) => other !== e && shareABranch(e, other)));
        if (clash.length) add('duplicate-name', `${clash.length} ${singular.toLowerCase()} entries are named "${clash[0].name}"`, clash.map((e) => e.id));
      }
    }
  }
}
