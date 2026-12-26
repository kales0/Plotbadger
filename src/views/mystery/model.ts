// Reading the mystery: what is hidden, what points at it, when each thing comes out, and whether the
// player could have worked it out by then. Pure functions over store data.

import type { Beat, Entity } from '../../../shared/types.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { inBranch } from '../../../shared/graph.ts';
import { locationAccess, orderedBeats } from '../../../shared/access.ts';
import { beatPosition, comparePositions } from '../../../shared/checks.ts';
import { asNumber, asRows, asString, asStrings } from '../../lib/util.ts';

/** How many independent clues a secret should have before the player can be expected to see it. */
export const ENOUGH_CLUES = 3;

export interface ClueInfo {
  id: string;
  e: Entity;
  pointsTo: string[];      // secrets on the board
  from: string[];          // clues it is deduced from
  contradicts: string[];
  herring: boolean;
  level: number;           // 0 = found, 1+ = reasoned from others
  foundIn?: string;        // beat it becomes available in
  tooLate: string[];       // secrets that are already out by then
}

export interface SecretInfo {
  id: string;
  e: Entity;
  cases: string[];
  direct: string[];        // clues that point straight at it
  support: string[];       // evidence that reaches it, through deductions too; red herrings do not count
  inTime: string[];        // the part of `support` available by the time it comes out
  outs: string[];          // every beat it comes out in
  out?: string;            // the first of them
}

export interface ActGroup { act?: Entity; beats: Beat[] }

export interface Mystery {
  clues: Map<string, ClueInfo>;
  secrets: Map<string, SecretInfo>;
  cases: Entity[];         // in the order they open
  beats: Beat[];           // in telling order
  rank: Map<string, number>;
  acts: ActGroup[];
  actOf: (beatId: string) => string;   // '' = no act
}

const unique = <T,>(list: T[]): T[] => [...new Set(list)];

/** Ids of entries that name `id` in one of their fields. */
export const usedBy = (index: BadgerIndex, id: string, type: string, field: string): string[] =>
  (index.in.get(id) ?? []).filter((x) => x.via === 'field' && x.field === field && index.byId.get(x.from)?.type === type).map((x) => x.from);

export function storyOrder(index: BadgerIndex, branch: string | null): Pick<Mystery, 'beats' | 'rank' | 'acts' | 'actOf'> {
  const beats = orderedBeats(index, branch);
  const rank = new Map(beats.map((b, i) => [b.id, i]));
  const actOf = (beatId: string): string => {
    const seen = new Set<string>();
    let cur = index.byId.get(beatId);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      const act = asString(cur.act);
      if (act && index.byId.has(act)) return act;
      cur = index.byId.get(asString(cur.parent));
    }
    return '';
  };
  const acts: ActGroup[] = [];
  for (const b of beats) {
    const id = actOf(b.id);
    const last = acts[acts.length - 1];
    if (last && (last.act?.id ?? '') === id) last.beats.push(b);
    else acts.push({ act: index.byId.get(id), beats: [b] });
  }
  return { beats, rank, acts, actOf };
}

/** Is beat `a` later in the telling than beat `b`? A beat and the moments inside it count as the same time. */
export function isLater(a: string, b: string, index: BadgerIndex, rank: Map<string, number>): boolean {
  if (a === b) return false;
  const pa = beatPosition(a, index);
  const pb = beatPosition(b, index);
  if (pa && pb) return comparePositions(pa, pb) > 0;
  return (rank.get(a) ?? Infinity) > (rank.get(b) ?? Infinity);
}

export function readMystery(index: BadgerIndex, branch: string | null): Mystery {
  const live = (type: 'clues' | 'secrets' | 'cases'): Entity[] => (index.byType[type] ?? []).filter((e) => e.status !== 'cut' && inBranch(e, branch, index));
  const story = storyOrder(index, branch);
  const { rank } = story;
  const earliest = (ids: string[]): string | undefined => ids.filter((x) => rank.has(x)).sort((a, b) => rank.get(a)! - rank.get(b)!)[0];

  const clueList = live('clues');
  const secretList = live('secrets');
  const clueIds = new Set(clueList.map((e) => e.id));
  const secretIds = new Set(secretList.map((e) => e.id));

  const clues = new Map<string, ClueInfo>();
  for (const e of clueList) {
    clues.set(e.id, {
      id: e.id, e,
      pointsTo: unique(asStrings(e.pointsTo)).filter((x) => secretIds.has(x)),
      from: unique(asStrings(e.derivedFrom)).filter((x) => clueIds.has(x) && x !== e.id),
      contradicts: unique(asStrings(e.contradicts)).filter((x) => clueIds.has(x) && x !== e.id),
      herring: e.redHerring === true, level: 0, tooLate: [],
    });
  }

  const levelOf = (id: string, path: string[]): number => {
    const c = clues.get(id)!;
    const from = c.from.filter((x) => !path.includes(x));
    if (from.length) return 1 + Math.max(...from.map((x) => levelOf(x, [...path, id])));
    return c.e.kind === 'deduction' ? 1 : 0;
  };
  // Set beats first; failing that, whoever hands it over; failing that, a deduction is ready once its facts are.
  const foundIn = (id: string, path: string[]): string | undefined => {
    const c = clues.get(id)!;
    const set = earliest([asString(c.e.beat), ...usedBy(index, id, 'beats', 'clues')]);
    if (set) return set;
    const given = earliest([...usedBy(index, id, 'puzzles', 'unlocks'), ...usedBy(index, id, 'dialogues', 'nodes.gives')].map((x) => asString(index.byId.get(x)?.beat)));
    if (given) return given;
    const facts = c.from.filter((x) => !path.includes(x)).map((x) => foundIn(x, [...path, id]));
    if (!facts.length || facts.some((x) => !x)) return undefined;
    return (facts as string[]).sort((a, b) => rank.get(b)! - rank.get(a)!)[0];
  };
  for (const c of clues.values()) { c.level = levelOf(c.id, [c.id]); c.foundIn = foundIn(c.id, [c.id]); }

  const pointers = new Map<string, string[]>();
  for (const c of clues.values()) for (const s of c.pointsTo) pointers.set(s, [...(pointers.get(s) ?? []), c.id]);
  const evidence = (id: string, seen: Set<string>): string[] => {
    if (seen.has(id)) return [];
    seen.add(id);
    const c = clues.get(id)!;
    if (c.herring) return [];
    return c.from.length ? c.from.flatMap((x) => evidence(x, seen)) : [id];
  };

  const caseList = live('cases');
  const secrets = new Map<string, SecretInfo>();
  for (const e of secretList) {
    const listed = usedBy(index, e.id, 'beats', 'reveals').filter((x) => rank.has(x));
    const own = asString(e.revealBeat);
    const outs = unique([...(rank.has(own) ? [own] : []), ...listed]).sort((a, b) => rank.get(a)! - rank.get(b)!);
    const out = rank.has(own) ? own : outs[0];
    const direct = pointers.get(e.id) ?? [];
    const seen = new Set<string>();
    const support = unique(direct.flatMap((x) => evidence(x, seen)));
    secrets.set(e.id, {
      id: e.id, e, direct, support, outs, out,
      cases: caseList.filter((c) => asStrings(c.secrets).includes(e.id)).map((c) => c.id),
      inTime: out ? support.filter((x) => { const at = clues.get(x)!.foundIn; return !!at && !isLater(at, out, index, rank); }) : support,
    });
  }
  for (const c of clues.values()) {
    if (c.foundIn) c.tooLate = c.pointsTo.filter((s) => { const out = secrets.get(s)!.out; return !!out && isLater(c.foundIn!, out, index, rank); });
  }

  const opens = (c: Entity): number => rank.get(asString(c.opensIn)) ?? Math.min(Infinity, ...asStrings(c.secrets).map((s) => rank.get(secrets.get(s)?.out ?? '') ?? Infinity));
  const cases = [...caseList].sort((a, b) => { const x = opens(a); const y = opens(b); return x === y ? asString(a.name).localeCompare(asString(b.name)) : x < y ? -1 : 1; });
  return { ...story, clues, secrets, cases };
}

// ───────────────────────── what needs a look ─────────────────────────

export function clueWarnings(c: ClueInfo, nameOf: (id: string) => string): string[] {
  const out: string[] = [];
  for (const s of c.tooLate) out.push(`Only available after "${nameOf(s)}" is already out`);
  return out;
}

export function clueLoose(c: ClueInfo, m: Mystery): boolean {
  if (c.herring || c.pointsTo.length) return false;
  for (const other of m.clues.values()) if (other.from.includes(c.id)) return false;
  return true;
}

export function secretWarnings(s: SecretInfo): string[] {
  const out: string[] = [];
  if (s.support.length === 0) out.push('No clue points to it');
  else if (s.support.length < ENOUGH_CLUES) out.push(`Only ${s.support.length} ${s.support.length === 1 ? 'clue points' : 'clues point'} to it`);
  if (s.out && s.support.length > 0 && s.inTime.length < Math.min(ENOUGH_CLUES, s.support.length)) out.push(s.inTime.length ? `Only ${s.inTime.length} of them available before it comes out` : 'None of them available before it comes out');
  return out;
}

// ───────────────────────── following the lines ─────────────────────────

/** Everything a clue, secret or beat hangs together with, itself included. */
export function related(m: Mystery, id: string): Set<string> {
  const seen = new Set<string>([id]);
  const up = (clue: string): void => { for (const x of m.clues.get(clue)?.from ?? []) if (!seen.has(x)) { seen.add(x); up(x); } };
  const down = (clue: string): void => {
    const c = m.clues.get(clue);
    if (!c) return;
    for (const s of c.pointsTo) { seen.add(s); for (const b of m.secrets.get(s)!.outs) seen.add(b); }
    for (const d of m.clues.values()) if (d.from.includes(clue) && !seen.has(d.id)) { seen.add(d.id); down(d.id); }
  };
  const secret = (s: string): void => { seen.add(s); for (const c of m.secrets.get(s)!.direct) { seen.add(c); up(c); } };
  if (m.clues.has(id)) {
    up(id);
    down(id);
    for (const x of m.clues.get(id)!.contradicts) seen.add(x);
    for (const c of m.clues.values()) if (c.contradicts.includes(id)) seen.add(c.id);
  } else if (m.secrets.has(id)) {
    secret(id);
    for (const b of m.secrets.get(id)!.outs) seen.add(b);
  } else if (m.rank.has(id)) {
    for (const s of m.secrets.values()) if (s.outs.includes(id)) secret(s.id);
    for (const c of m.clues.values()) if (c.foundIn === id) seen.add(c.id);
  }
  return seen;
}

// ───────────────────────── filters ─────────────────────────

export interface MysteryFilters { cases: string[]; acts: string[]; kinds: string[]; subtlety: string[]; attention: boolean; noHerrings: boolean }
export const NO_FILTERS: MysteryFilters = { cases: [], acts: [], kinds: [], subtlety: [], attention: false, noHerrings: false };

/** Saved filters may come from an older version of the view. */
export const reviveFilters = (raw: unknown): MysteryFilters => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { cases: asStrings(r.cases), acts: asStrings(r.acts), kinds: asStrings(r.kinds), subtlety: asStrings(r.subtlety), attention: r.attention === true, noHerrings: r.noHerrings === true };
};
export const filterCount = (f: MysteryFilters): number => f.cases.length + f.acts.length + f.kinds.length + f.subtlety.length + (f.attention ? 1 : 0) + (f.noHerrings ? 1 : 0);

export interface Shown { clues: Set<string>; secrets: Set<string> }

export function applyFilters(m: Mystery, f: MysteryFilters, search: string): Shown {
  const q = search.trim().toLowerCase();
  const ofSecrets = f.cases.length > 0 || f.acts.length > 0;
  let secrets = new Set([...m.secrets.values()].filter((s) =>
    (!f.cases.length || (s.cases.length ? s.cases.some((c) => f.cases.includes(c)) : f.cases.includes('')))
    && (!f.acts.length || (s.out ? f.acts.includes(m.actOf(s.out)) : false))).map((s) => s.id));
  const reaching = new Set<string>();
  if (ofSecrets) for (const s of secrets) for (const x of related(m, s)) reaching.add(x);
  let clues = new Set([...m.clues.values()].filter((c) =>
    (!f.kinds.length || f.kinds.includes(asString(c.e.kind)))
    && (!f.subtlety.length || f.subtlety.includes(asString(c.e.subtlety)))
    && !(f.noHerrings && c.herring)
    && (!ofSecrets || reaching.has(c.id) || (f.acts.length > 0 && !f.cases.length && !!c.foundIn && f.acts.includes(m.actOf(c.foundIn))))).map((c) => c.id));

  if (q || f.attention) {
    const hit = (e: Entity): boolean => !q || ['name', 'summary', 'truth', 'coverStory', 'firstReading', 'trueMeaning'].some((k) => asString(e[k]).toLowerCase().includes(q));
    const keep = new Set<string>();
    const add = (id: string): void => { for (const x of related(m, id)) keep.add(x); };
    for (const id of secrets) { const s = m.secrets.get(id)!; if (hit(s.e) && (!f.attention || !s.out || secretWarnings(s).length > 0)) add(id); }
    for (const id of clues) { const c = m.clues.get(id)!; if (hit(c.e) && (!f.attention || c.tooLate.length > 0 || clueLoose(c, m))) add(id); }
    secrets = new Set([...secrets].filter((x) => keep.has(x)));
    clues = new Set([...clues].filter((x) => keep.has(x)));
  }
  return { clues, secrets };
}

// ───────────────────────── evidence in a case ─────────────────────────

export type EvidenceState = { ok: true; from?: string } | { ok: false; why: string };

/** Can the player have this clue or item in hand by the time the case is resolved? */
export function evidenceCheck(index: BadgerIndex, branch: string | null, m: Mystery): (id: string, resolvedIn: string | undefined) => EvidenceState {
  let access: ReturnType<typeof locationAccess> | undefined;
  return (id, resolvedIn) => {
    const e = index.byId.get(id);
    if (!e) return { ok: false, why: 'This entry does not exist' };
    let at: string | undefined;
    if (e.type === 'clues') {
      at = m.clues.get(id)?.foundIn;
      if (!at) return { ok: false, why: 'No beat makes this available' };
    } else {
      const given = [...usedBy(index, id, 'puzzles', 'unlocks'), ...usedBy(index, id, 'dialogues', 'nodes.gives')].map((x) => asString(index.byId.get(x)?.beat));
      const beats = [asString(e.obtainedIn), ...given].filter((x) => m.rank.has(x)).sort((a, b) => m.rank.get(a)! - m.rank.get(b)!);
      at = beats[0];
      const loc = asString(e.location);
      if (!at && loc) {
        access ??= locationAccess(index, branch);
        if (access.tracked) {
          const opens = access.firstOpen.get(loc);
          if (opens === undefined) return { ok: false, why: 'The place it is found never opens to the player' };
          at = opens || undefined;
        }
      }
      if (!at && !loc && !asString(e.holder) && !given.length) return { ok: false, why: 'Nothing says where the player gets it' };
    }
    if (at && resolvedIn && m.rank.has(resolvedIn) && isLater(at, resolvedIn, index, m.rank)) {
      return { ok: false, why: `Only available from "${asString(index.byId.get(at)?.name)}", after the case is resolved` };
    }
    return { ok: true, from: at };
  };
}

/** Suspect rows, whatever the file holds. */
export interface Suspect extends Record<string, unknown> { who?: string; motive?: string; means?: string; opportunity?: string; alibi?: string; truth?: string }
export const suspectsOf = (c: Entity): Suspect[] => asRows<Suspect>(c.suspects);

export const orderNumber = (e: Entity | undefined): number => asNumber(e?.order) ?? Infinity;
