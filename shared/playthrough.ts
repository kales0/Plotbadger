// Plotbadger — can the game be played through? A pure simulation of the player moving through the beats
// in telling order: where they can go, who can be talked to, what can be found, what can be solved,
// and what is still missing when a beat asks for it. Used by the Playthrough and Map views and by checks.
//
// A beat's own places, with everything inside them, are the only places the player can go to during that beat.
// One of them stays locked while a puzzle unlocks it or an exchange gives it and that has not happened yet.
// What is at a place belongs to a beat's version of it: an item, clue, puzzle or conversation that names a beat
// is only there during that beat.
//
// Assumptions: the player does everything possible at every beat, anything once obtained stays obtained,
// and an unmet requirement is recorded as a blocker while the walk continues past it.
//
// Every `reason` is a predicate that reads on from the entry's name:
// "<Locker> needs Keycard, which is at Server room, which is not part of the story until The blackout".
// Erasable TypeScript only. No Node or DOM imports.

import type { Beat, CollectionKey, Entity } from './types.ts';
import type { BadgerIndex } from './graph.ts';
import { inBranch } from './graph.ts';
import { beatPlaces, locationAccess, withDescendants } from './access.ts';

export type PlayKind = 'item' | 'clue' | 'secret' | 'puzzle' | 'dialogue' | 'exchange' | 'location' | 'beat';

/** Something that is missing, and why. */
export interface PlayNeed { kind: PlayKind; id: string; reason: string }

/** One entry of a beat's `requires`. */
export interface PlayRequirement {
  id: string;
  /** Undefined when the id does not exist or cannot be a requirement. */
  kind?: PlayKind;
  met: boolean;
  /** Set when not met. */
  reason?: string;
}

export interface PlayExchange {
  dialogue: string;
  /** Position in the dialogue's `nodes`. */
  index: number;
  key: string;
  kind: string;
  prompt: string;
  /** new = possible for the first time at this beat; open = was already possible; locked = not possible yet. */
  state: 'new' | 'open' | 'locked';
  gives: string[];
  /** Entries still missing. Only for locked exchanges. */
  needs: PlayNeed[];
  /** Index of the exchange that has to happen first and has not. */
  follows?: number;
  /** Set when locked. */
  reason?: string;
}

export interface PlayDialogue { id: string; character?: string; location?: string; exchanges: PlayExchange[] }

/** A place of a beat that the player cannot get into. */
export interface PlayLock {
  id: string;
  /** The puzzle or dialogue that unlocks it. Not set when nothing can unlock it in this beat or after it. */
  by?: string;
  /** The locked place it is inside of, when the lock is not its own. */
  inside?: string;
}

export interface PlayBeat {
  beat: Beat;
  index: number;
  /** Act id, inherited from the parent beat when the beat has none of its own. */
  act?: string;
  /** The places the beat is set at. With everything inside them, they are the only places the player can go to during it. */
  places: string[];
  /** The beat those places come from, when this is a moment with no places of its own. */
  placesFrom?: string;
  /** Every place the player can go to at the end of this beat: its places and what is inside them, without what is locked. */
  openLocations: string[];
  /** Places of this beat that are still locked at its end. */
  lockedPlaces: PlayLock[];
  availableDialogues: string[];
  dialogues: PlayDialogue[];
  /** Key, optional and unclassified items that come within reach at this beat. */
  itemsNowObtainable: string[];
  flavorNowObtainable: string[];
  cluesNowObtainable: string[];
  puzzlesNowSolvable: string[];
  /** Puzzles the player meets at this beat (or met earlier) and cannot solve yet. */
  puzzlesWaiting: { id: string; needs: PlayNeed[]; reason: string }[];
  secretsRevealed: string[];
  requirements: PlayRequirement[];
  /** The requirements that are not met. */
  blockers: PlayRequirement[];
  /** False when nothing about places, people, finds, puzzles or requirements is tied to this beat yet. */
  modelled: boolean;
}

export type PlayRoute = 'location' | 'protagonist' | 'beat' | 'puzzle' | 'exchange' | 'item' | 'deduction' | 'solved' | 'talked';

/** When and how something first came within the player's reach. `from` is the place, puzzle, dialogue… it came from. */
export interface PlayObtained { index: number; beat: string; how: PlayRoute; from?: string }

/** Something the player can never get, solve, reach or say in this branch. */
export interface PlayFinding {
  kind: 'item' | 'clue' | 'puzzle' | 'exchange' | 'location';
  /** Entry id. For an exchange: its dialogue. */
  id: string;
  /** For an exchange: its position in `nodes`, and what the player says. */
  exchange?: number;
  label?: string;
  reason: string;
}

export interface Playthrough {
  /** False while no beat has a place: every place then counts as reachable in every beat. */
  tracked: boolean;
  beats: PlayBeat[];
  never: PlayFinding[];
  /** Item, clue, secret, puzzle and dialogue ids -> when they were first obtained, solved or talked through. */
  obtained: Map<string, PlayObtained>;
  blockerCount: number;
}

interface Exchange { id: string; dialogue: string; index: number; key: string; follows: string; kind: string; prompt: string; requires: string[]; gives: string[] }
interface Talk { d: Entity; beat: string; until: string; location: string; end: number; exchanges: Exchange[] }
type Route = [how: PlayRoute, from?: string];

const KIND_OF: Partial<Record<CollectionKey, PlayKind>> = {
  items: 'item', clues: 'clue', secrets: 'secret', puzzles: 'puzzle', dialogues: 'dialogue', locations: 'location', beats: 'beat',
};
/** Far above any real project: every pass has to add something, so this only stops a bug from hanging the app. */
const MAX_PASSES = 5000;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))] : []);

function exchangesOf(d: Entity): Exchange[] {
  if (!Array.isArray(d.nodes)) return [];
  return (d.nodes as unknown[]).flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
    const n = raw as Record<string, unknown>;
    return [{
      id: `${d.id}#${index}`, dialogue: d.id, index, key: str(n.key).trim(), follows: str(n.follows).trim(), kind: str(n.kind),
      prompt: str(n.prompt).trim(), requires: ids(n.requires), gives: ids(n.gives),
    }];
  });
}

export function simulatePlaythrough(index: BadgerIndex, activeBranch: string | null): Playthrough {
  const access = locationAccess(index, activeBranch);
  const { beats, tracked } = access;
  const last = beats.length - 1;

  const live = (type: CollectionKey): Entity[] => (index.byType[type] ?? []).filter((e) => e.status !== 'cut' && inBranch(e, activeBranch, index));
  const items = live('items');
  const clues = live('clues');
  const secrets = live('secrets');
  const puzzles = live('puzzles');
  const dialogues = live('dialogues');
  const interactables = live('interactables');
  const locations = live('locations');
  const places = new Set(locations.map((l) => l.id));
  const alive = new Set([...items, ...clues, ...secrets, ...puzzles, ...dialogues].map((e) => e.id));

  const get = (id: string): Entity | undefined => index.byId.get(id);
  const name = (id: string): string => str(get(id)?.name) || id;
  /** A reference that points at an existing entry of the right collection; a broken one counts as not set. */
  const ref = (v: unknown, type: CollectionKey): string => { const id = str(v); return id && get(id)?.type === type ? id : ''; };
  /** Who a conversation is with: a character, or a computer or other interactable. */
  const partner = (d: Entity): string => ref(d.character, 'characters') || ref(d.character, 'interactables');
  /** An interactable can be used where it stands, in every beat that has that place open. */
  const usable = (id: string, open: Set<string>): boolean => { const place = ref(get(id)?.location, 'locations'); return !!place && open.has(place); };
  const insides = new Map<string, string[]>();
  const within = (id: string): string[] => {
    let list = insides.get(id);
    if (!list) insides.set(id, (list = withDescendants(id, index).filter((x) => places.has(x))));
    return list;
  };

  const at = new Map(beats.map((b, i) => [b.id, i]));
  // A beat lasts until the end of its last moment.
  const endOf = beats.map((_, i) => i);
  beats.forEach((b, i) => {
    const seen = new Set<string>([b.id]);
    for (let up = str(b.parent); up && !seen.has(up); up = str(get(up)?.parent)) {
      seen.add(up);
      const j = at.get(up);
      if (j !== undefined) endOf[j] = Math.max(endOf[j], i);
    }
  });
  const reached = (beatId: string, i: number): boolean => !beatId || (at.get(beatId) ?? Infinity) <= i;
  /** Beat i is that beat or one of its moments. */
  const during = (beatId: string, i: number): boolean => { const k = at.get(beatId); return k !== undefined && k <= i && i <= endOf[k]; };

  const talk = new Map<string, Talk>(dialogues.map((d) => {
    const beat = ref(d.beat, 'beats');
    const until = ref(d.until, 'beats');
    // A conversation that belongs to a beat and names no beat to end with lasts for that beat only.
    const stop = at.get(until) ?? at.get(beat);
    const where = ref(d.location, 'locations') || ref(get(ref(d.character, 'interactables'))?.location, 'locations');
    return [d.id, { d, beat, until, location: where, end: stop === undefined ? last : endOf[stop], exchanges: exchangesOf(d) }];
  }));
  const talks = [...talk.values()];
  const previous = (x: Exchange): Exchange | undefined => talk.get(x.dialogue)?.exchanges.find((y) => y.key === x.follows);
  const givenBy = new Map<string, Exchange[]>();
  for (const t of talks) for (const x of t.exchanges) for (const id of x.gives) givenBy.set(id, [...(givenBy.get(id) ?? []), x]);
  const unlockedBy = new Map<string, Entity[]>();
  for (const p of puzzles) for (const id of ids(p.unlocks)) unlockedBy.set(id, [...(unlockedBy.get(id) ?? []), p]);

  // ───────────────────────── the walk ─────────────────────────

  /** Items, clues, secrets, puzzles, exchanges ("<dialogue>#<n>") and dialogues -> when they were first had. */
  const got = new Map<string, PlayObtained>();
  /** The places of each beat with everything inside them, locked or not. Every place while no beat has one. */
  const onBeat = beats.map((b) => access.openAt.get(b.id) ?? new Set<string>());
  /** Places the player can go to at the end of each beat. */
  const openAt: Set<string>[] = [];
  /** Places that are still locked at the end of each beat -> the locked place that covers them, which is themselves when the lock is their own. */
  const lockedAt: Map<string, string>[] = [];

  /** What opens a locked place: `key` is what has to have happened, `by` the puzzle or dialogue it belongs to, `here` whether it can be tried in beat i. */
  interface Key { key: string; by: string; here: (i: number) => boolean }
  const keys = new Map<string, Key[]>();
  for (const place of tracked ? places : []) {
    const list: Key[] = [
      ...(unlockedBy.get(place) ?? []).map((p): Key => {
        const own = ref(p.beat, 'beats');
        const where = ref(p.location, 'locations');
        return { key: p.id, by: p.id, here: (i) => (!own || during(own, i)) && (!where || onBeat[i].has(where)) };
      }),
      ...(givenBy.get(place) ?? []).map((x): Key => {
        const t = talk.get(x.dialogue)!;
        return { key: x.id, by: x.dialogue, here: (i) => reached(t.beat, i) && i <= t.end && (!t.location || onBeat[i].has(t.location)) };
      }),
    ];
    if (list.length) keys.set(place, list);
  }
  /** The places of beat i that are locked with what the player has done so far. */
  const locksNow = (i: number): Map<string, string> => {
    const locked = new Map<string, string>();
    for (const [place, list] of keys) {
      if (!onBeat[i].has(place) || list.some((k) => got.has(k.key))) continue;
      for (const x of within(place)) if (x === place || !locked.has(x)) locked.set(x, place);
    }
    return locked;
  };
  const unlocked = (i: number, locked: Map<string, string>): Set<string> => new Set([...onBeat[i]].filter((x) => !locked.has(x)));

  const canTalk = (t: Talk, i: number, open: Set<string>): boolean => reached(t.beat, i) && i <= t.end && (!t.location || open.has(t.location));

  /** Is a requirement satisfied at beat i, with these places within reach? */
  const met = (id: string, i: number, open: Set<string>): boolean => {
    const e = get(id);
    if (!e) return false;
    // A computer or another interactable is there to be used wherever its place is open.
    if (e.type === 'interactables') return usable(id, open);
    const kind = KIND_OF[e.type];
    if (!kind) return true;                       // not something a player can lack
    if (kind === 'beat') return reached(id, i);
    if (kind === 'location') return open.has(id);
    return (got.get(id)?.index ?? Infinity) <= i;
  };

  const grantRoute = (id: string): Route | undefined => {
    const p = unlockedBy.get(id)?.find((x) => got.has(x.id));
    if (p) return ['puzzle', p.id];
    const x = givenBy.get(id)?.find((y) => got.has(y.id));
    return x ? ['exchange', x.dialogue] : undefined;
  };
  const itemRoute = (e: Entity, i: number, open: Set<string>): Route | undefined => {
    const holder = ref(e.holder, 'characters');
    if (holder && get(holder)?.role === 'protagonist') return ['protagonist', holder];
    const place = ref(e.location, 'locations');
    const beat = ref(e.obtainedIn, 'beats');
    // With a place and a beat it lies in that beat's version of the place.
    if (place && open.has(place) && (!beat || during(beat, i))) return ['location', place];
    if (!place && beat && reached(beat, i)) return ['beat', beat];
    return grantRoute(e.id);
  };
  const clueRoute = (e: Entity, i: number, open: Set<string>): Route | undefined => {
    const place = ref(e.foundAt, 'locations');
    const beat = ref(e.beat, 'beats');
    if (place && open.has(place) && (!beat || during(beat, i))) return ['location', place];
    const via = ref(e.via, 'items');
    if (via && got.has(via)) return ['item', via];
    // Found in a computer or another interactable: the player has it once that can be used.
    const on = ref(e.via, 'interactables');
    if (on && usable(on, open) && (!beat || during(beat, i))) return ['location', ref(get(on)?.location, 'locations')];
    if (!place && beat && reached(beat, i)) return ['beat', beat];
    const parts = ids(e.derivedFrom);
    if (parts.length && parts.every((c) => got.has(c))) return ['deduction', parts[0]];
    return grantRoute(e.id);
  };
  const secretRoute = (e: Entity, i: number): Route | undefined => {
    const beat = ref(e.revealBeat, 'beats');
    if (beat && reached(beat, i)) return ['beat', beat];
    if (ids(beats[i].reveals).includes(e.id)) return ['beat', beats[i].id];
    return grantRoute(e.id);
  };
  const puzzleMissing = (p: Entity, i: number, open: Set<string>): string[] => [...ids(p.requiresItems), ...ids(p.requiresPuzzles)].filter((id) => !met(id, i, open));
  const canSolve = (p: Entity, i: number, open: Set<string>): boolean => {
    const own = ref(p.beat, 'beats');
    const place = ref(p.location, 'locations');
    return (!own || during(own, i)) && (!place || open.has(place)) && puzzleMissing(p, i, open).length === 0;
  };
  const canSay = (x: Exchange, i: number, open: Set<string>): boolean => {
    if (x.follows) { const before = previous(x); if (!before || !got.has(before.id)) return false; }
    return x.requires.every((id) => met(id, i, open));
  };

  beats.forEach((b, i) => {
    const take = (id: string, [how, from]: Route): void => { if (!got.has(id)) got.set(id, { index: i, beat: b.id, how, ...(from ? { from } : {}) }); };
    for (let pass = 0; pass < MAX_PASSES; pass++) {
      const before = got.size;
      // A puzzle solved or an exchange had in the pass before may have unlocked a place of this beat.
      const open = unlocked(i, locksNow(i));
      for (const e of secrets) if (!got.has(e.id)) { const r = secretRoute(e, i); if (r) take(e.id, r); }
      for (const e of items) if (!got.has(e.id)) { const r = itemRoute(e, i, open); if (r) take(e.id, r); }
      for (const e of clues) if (!got.has(e.id)) { const r = clueRoute(e, i, open); if (r) take(e.id, r); }
      for (const p of puzzles) if (!got.has(p.id) && canSolve(p, i, open)) take(p.id, ['solved', ref(p.location, 'locations')]);
      for (const t of talks) if (canTalk(t, i, open)) for (const x of t.exchanges) {
        if (got.has(x.id) || !canSay(x, i, open)) continue;
        take(x.id, ['talked', x.dialogue]);
        take(x.dialogue, ['talked', partner(t.d)]);
      }
      if (got.size === before) break;
    }
    const locked = locksNow(i);
    lockedAt.push(locked);
    openAt.push(unlocked(i, locked));
  });

  // ───────────────────────── why not? ─────────────────────────

  const since = (id: string): number => got.get(id)?.index ?? Infinity;
  const elsewhere = (id: string): string => (get(id)?.status === 'cut' ? 'is cut' : 'is in another branch');

  /** How a reason refers to the beat it describes. It is "this beat" unless things are explained as they stood in another one. */
  let theBeat = 'this beat';
  const seenFrom = <T>(words: string, explain: () => T): T => {
    const was = theBeat;
    theBeat = words;
    try { return explain(); } finally { theBeat = was; }
  };

  /** What unlocks a place that is locked at beat i: something that can be tried in that beat, or else what is done first after it. */
  const unlocker = (place: string, i: number): string | undefined => {
    const list = keys.get(place) ?? [];
    return (list.find((k) => k.here(i)) ?? list.filter((k) => since(k.key) < Infinity).sort((a, b) => since(a.key) - since(b.key))[0])?.by;
  };
  /** Predicate for a place the player cannot go to at beat i. */
  const whyShut = (place: string, i: number): string => {
    if (!places.has(place)) return elsewhere(place);
    const root = lockedAt[i].get(place);
    if (root) {
      const by = unlocker(root, i);
      const lock = by ? `is locked until ${name(by)} is done` : `is locked, and nothing unlocks it in ${theBeat}`;
      return root === place ? lock : `is inside ${name(root)}, which ${lock}`;
    }
    const next = onBeat.findIndex((s, j) => j > i && s.has(place));
    if (next >= 0) return `is not part of the story until ${name(beats[next].id)}`;
    return onBeat.some((s) => s.has(place)) ? `is not one of ${theBeat}'s places` : 'is in no beat';
  };
  /** "is at Server room, which is not part of the story until X" */
  const atPlace = (place: string, i: number): string => `is at ${name(place)}, which ${whyShut(place, i)}`;
  /** Names a beat that has not been reached at beat i. */
  const later = (beat: string): string => `${name(beat)}, ${at.has(beat) ? 'later in the story' : `which ${elsewhere(beat)}`}`;
  const quote = (x: Exchange): string => (x.prompt ? `"${x.prompt.length > 60 ? `${x.prompt.slice(0, 57).trimEnd()}…` : x.prompt}"` : `exchange ${x.key || x.index + 1}`);
  /** "Keycard, which is at …". Stops when the chain gets long or bites its own tail. */
  const chain = (id: string, i: number, trail: string[]): string => (trail.includes(id) ? `${name(id)} first` : trail.length >= 3 ? name(id) : `${name(id)}, which ${why(id, i, trail)}`);
  const needing = (missing: string[], i: number, trail: string[]): string => {
    if (missing.length === 1) return `needs ${chain(missing[0], i, trail)}`;
    const names = missing.map(name);
    return missing.length > 3 ? `needs ${names.slice(0, 3).join(', ')} and ${missing.length - 3} more` : `needs ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  };
  /** The last step of a beat during which a place was one of its places, or the beat's own step. */
  const stepWith = (own: number, place: string): number => {
    for (let j = endOf[own]; j > own; j--) if (onBeat[j].has(place)) return j;
    return own;
  };

  /** Why this entry is out of the player's hands at beat i. */
  function why(id: string, i: number, trail: string[] = []): string {
    const e = get(id);
    if (!e) return 'does not exist';
    if (e.type === 'beats') return at.has(id) ? 'comes later in the story' : elsewhere(id);
    if (e.type === 'locations') return whyShut(id, i);
    if (!alive.has(id)) return elsewhere(id);
    const next = [...trail, id];
    if (e.type === 'puzzles') return whyPuzzle(e, i, next);
    if (e.type === 'dialogues') return whyDialogue(talk.get(id)!, i, next);

    // Items, clues and secrets can come from several places: explain the one that pays off first.
    const routes: { at: number; text: string }[] = [];
    const place = e.type === 'secrets' ? '' : ref(e.type === 'items' ? e.location : e.foundAt, 'locations');
    const beat = ref(e.type === 'items' ? e.obtainedIn : e.type === 'clues' ? e.beat : e.revealBeat, 'beats');
    const verb = e.type === 'items' ? 'is obtained in' : e.type === 'clues' ? 'is available from' : 'comes out in';
    const own = at.get(beat);
    if (place && beat) {
      // It lies in that beat's version of the place, so it is there during that beat only.
      const there = own === undefined ? -1 : openAt.findIndex((s, j) => j > i && j >= own && j <= endOf[own] && s.has(place));
      if (own === undefined || (i < own && there >= 0)) routes.push({ at: there < 0 ? Infinity : there, text: `${verb} ${later(beat)}` });
      else if (i >= own && i <= endOf[own]) routes.push({ at: there < 0 ? Infinity : there, text: atPlace(place, i) });
      else routes.push({ at: Infinity, text: `can only be ${e.type === 'items' ? 'obtained' : 'found'} in ${name(beat)}, where it ${seenFrom('that beat', () => atPlace(place, stepWith(own, place)))}` });
    } else if (place) {
      const there = openAt.findIndex((s, j) => j > i && s.has(place));
      routes.push({ at: there < 0 ? Infinity : there, text: atPlace(place, i) });
    } else if (beat) {
      routes.push({ at: own ?? Infinity, text: `${verb} ${later(beat)}` });
    }
    const via = e.type === 'clues' ? ref(e.via, 'items') : '';
    if (via) routes.push({ at: since(via), text: `is on ${chain(via, i, next)}` });
    const on = e.type === 'clues' ? ref(e.via, 'interactables') : '';
    if (on) { const spot = ref(get(on)?.location, 'locations'); const there = spot ? openAt.findIndex((open, j) => j > i && open.has(spot)) : -1; routes.push({ at: there < 0 ? Infinity : there, text: spot ? `is found in ${name(on)}, ${atPlace(spot, i)}` : `is found in ${name(on)}, which is in no place yet` }); }
    if (e.type === 'secrets') beats.forEach((b, j) => { if (b.id !== beat && ids(b.reveals).includes(id)) routes.push({ at: j, text: `${verb} ${later(b.id)}` }); });
    for (const p of unlockedBy.get(id) ?? []) routes.push({ at: since(p.id), text: next.includes(p.id) ? `is unlocked by ${name(p.id)}, which needs it first` : `is unlocked by ${chain(p.id, i, next)}` });
    for (const x of givenBy.get(id) ?? []) routes.push({ at: since(x.id), text: next.includes(x.id) ? `is given in ${name(x.dialogue)}, which needs it first` : `is given in ${name(x.dialogue)}, where ${quote(x)} ${whyExchange(x, i, next)}` });
    const parts = e.type === 'clues' ? ids(e.derivedFrom).filter((c) => since(c) > i) : [];
    if (parts.length) routes.push({ at: Math.max(...parts.map(since)), text: `is deduced from ${parts.length === 1 ? chain(parts[0], i, next) : parts.slice(0, 3).map(name).join(' and ')}` });
    if (routes.length) return routes.reduce((a, b) => (b.at < a.at ? b : a)).text;

    if (e.type === 'items') {
      const holder = ref(e.holder, 'characters');
      return holder ? `is held by ${name(holder)}, and no exchange gives it` : 'has no place, holder or beat where it is obtained';
    }
    if (e.type === 'clues') {
      const planted = beats.find((b) => ids(b.clues).includes(id));
      return planted ? `is planted in ${name(planted.id)}, but has no place, item or beat of its own` : 'has no place, item, beat or exchange it comes from';
    }
    return 'is not revealed by any beat or exchange';
  }

  function whyPuzzle(p: Entity, i: number, trail: string[]): string {
    const beat = ref(p.beat, 'beats');
    const own = at.get(beat);
    if (beat && (own === undefined || i < own)) return `belongs to ${later(beat)}`;
    const place = ref(p.location, 'locations');
    const stuck = (j: number, seen = j): string => {
      if (place && !openAt[seen].has(place)) return atPlace(place, seen);
      const missing = puzzleMissing(p, j, openAt[j]);
      return missing.length ? needing(missing, j, trail) : 'cannot be solved yet';
    };
    // A puzzle that belongs to a beat is explained as things stood when that beat ended.
    if (own !== undefined && i > endOf[own]) return `can only be solved in ${name(beat)}, where it ${seenFrom('that beat', () => stuck(endOf[own], place ? stepWith(own, place) : endOf[own]))}`;
    return stuck(i);
  }

  /** Why the conversation itself cannot happen at beat i; '' when it can. */
  function whyNoTalk(t: Talk, i: number): string {
    const start = at.get(t.beat);
    if (start !== undefined && t.end < start) return `ends with ${name(t.until)}, before it starts in ${name(t.beat)}`;
    if (!reached(t.beat, i)) return `starts in ${later(t.beat)}`;
    if (i > t.end) return `ended with ${name(t.until || t.beat)}`;
    return t.location && !openAt[i].has(t.location) ? atPlace(t.location, i) : '';
  }
  function whyDialogue(t: Talk, i: number, trail: string[]): string {
    if (!t.exchanges.length) return 'has no exchanges yet';
    const closed = whyNoTalk(t, i);
    if (closed) return closed;
    const first = t.exchanges.find((x) => !x.follows) ?? t.exchanges[0];
    return trail.includes(first.id) ? 'needs itself first' : `starts with ${quote(first)}, which ${whyExchange(first, i, trail)}`;
  }
  function whyExchange(x: Exchange, i: number, trail: string[]): string {
    const closed = whyNoTalk(talk.get(x.dialogue)!, i);
    if (closed) return `is in a conversation that ${closed}`;
    const next = [...trail, x.id];
    const missing = x.requires.filter((id) => !met(id, i, openAt[i]));
    if (missing.length) return needing(missing, i, next);
    if (x.follows) {
      const before = previous(x);
      if (!before) return `follows "${x.follows}", which does not exist`;
      if (next.includes(before.id)) return `follows ${quote(before)} in a loop`;
      if (since(before.id) > i) return next.length >= 4 ? `follows ${quote(before)}` : `follows ${quote(before)}, which ${whyExchange(before, i, next)}`;
    }
    return 'is not possible yet';
  }

  const needsOf = (missing: string[], i: number, trail: string[]): PlayNeed[] => missing.map((id) => {
    const type = get(id)?.type;
    return { id, kind: (type && KIND_OF[type]) || 'item', reason: why(id, i, trail) };
  });

  // ───────────────────────── one record per beat ─────────────────────────

  const byBeat = (list: Entity[], i: number): string[] => list.filter((e) => since(e.id) === i).map((e) => e.id);
  const actOf = (b: Beat): string | undefined => {
    const seen = new Set<string>();
    for (let cur: Entity | undefined = b; cur && cur.type === 'beats' && !seen.has(cur.id); cur = get(str(cur.parent))) {
      seen.add(cur.id);
      const act = ref(cur.act, 'acts');
      if (act) return act;
    }
    return undefined;
  };
  const tied = new Set<string>();
  for (const e of items) tied.add(str(e.obtainedIn));
  for (const e of [...clues, ...puzzles, ...dialogues]) tied.add(str(e.beat));
  for (const e of secrets) tied.add(str(e.revealBeat));
  const plain = items.filter((e) => e.role !== 'flavor');
  const flavor = items.filter((e) => e.role === 'flavor');

  const steps = beats.map((beat, i): PlayBeat => {
    const here = openAt[i];
    const set = beatPlaces(beat, index);
    const now = talks.filter((t) => canTalk(t, i, here));
    const listed = ids(beat.puzzles);
    const waiting = (p: Entity): boolean => {
      if (since(p.id) <= i) return false;
      if (listed.includes(p.id)) return true;
      const own = ref(p.beat, 'beats');
      const place = ref(p.location, 'locations');
      return own ? during(own, i) : !place || here.has(place);
    };
    const requirements = ids(beat.requires).map((id): PlayRequirement => {
      const type = get(id)?.type;
      const ok = met(id, i, here);
      return { id, kind: type && KIND_OF[type], met: ok, ...(ok ? {} : { reason: why(id, i) }) };
    });
    return {
      beat, index: i, act: actOf(beat),
      places: set.places.filter((id) => places.has(id)),
      ...(set.from ? { placesFrom: set.from } : {}),
      openLocations: [...here],
      lockedPlaces: [...lockedAt[i]].map(([id, root]): PlayLock => {
        const by = unlocker(root, i);
        return { id, ...(by ? { by } : {}), ...(root === id ? {} : { inside: root }) };
      }),
      availableDialogues: now.map((t) => t.d.id),
      dialogues: now.map((t) => ({
        id: t.d.id, character: partner(t.d) || undefined, location: t.location || undefined,
        exchanges: t.exchanges.map((x): PlayExchange => {
          const base = { dialogue: x.dialogue, index: x.index, key: x.key, kind: x.kind, prompt: x.prompt, gives: x.gives };
          const when = since(x.id);
          if (when <= i) return { ...base, state: when === i ? 'new' : 'open', needs: [] };
          const prior = x.follows ? previous(x) : undefined;
          return {
            ...base, state: 'locked', reason: whyExchange(x, i, []),
            needs: needsOf(x.requires.filter((id) => !met(id, i, here)), i, [x.id]),
            ...(prior && since(prior.id) > i ? { follows: prior.index } : {}),
          };
        }),
      })),
      itemsNowObtainable: byBeat(plain, i),
      flavorNowObtainable: byBeat(flavor, i),
      cluesNowObtainable: byBeat(clues, i),
      puzzlesNowSolvable: byBeat(puzzles, i),
      puzzlesWaiting: puzzles.filter(waiting).map((p) => ({ id: p.id, needs: needsOf(puzzleMissing(p, i, here), i, [p.id]), reason: why(p.id, i) })),
      secretsRevealed: byBeat(secrets, i),
      requirements,
      blockers: requirements.filter((r) => !r.met),
      modelled: tied.has(beat.id) || [beat.requires, beat.locations, beat.items, beat.puzzles, beat.clues, beat.reveals].some((v) => ids(v).length > 0),
    };
  });

  // ───────────────────────── never ─────────────────────────

  const never: PlayFinding[] = [];
  if (beats.length) {
    // Outside the page of a beat, "this beat" would say nothing: the beat is named instead.
    const asOf = (i: number, explain: () => string): string => seenFrom(name(beats[i].id), explain);
    /** Something with a place and no beat of its own is explained as things stood the last time that place was part of the story. */
    const lastChance = (place: string, beat: string): number => {
      if (place && !beat) for (let j = last; j >= 0; j--) if (onBeat[j].has(place)) return j;
      return last;
    };
    const missed = (e: Entity, place: unknown, beat: unknown): string => {
      const i = lastChance(ref(place, 'locations'), ref(beat, 'beats'));
      return asOf(i, () => why(e.id, i));
    };
    for (const e of items) if (e.role === 'key' && !got.has(e.id)) never.push({ kind: 'item', id: e.id, reason: missed(e, e.location, e.obtainedIn) });
    for (const e of clues) if (!got.has(e.id)) never.push({ kind: 'clue', id: e.id, reason: missed(e, e.foundAt, e.beat) });
    for (const e of puzzles) if (!got.has(e.id)) never.push({ kind: 'puzzle', id: e.id, reason: missed(e, e.location, e.beat) });
    for (const t of talks) {
      // Explain it as things stood the last time the conversation was possible.
      let when = -1;
      for (let i = last; i >= 0 && when < 0; i--) if (canTalk(t, i, openAt[i])) when = i;
      const i = when < 0 ? Math.min(t.end, last) : when;
      for (const x of t.exchanges) {
        if (got.has(x.id)) continue;
        const reason = asOf(i, () => whyExchange(x, i, []));
        never.push({
          kind: 'exchange', id: x.dialogue, exchange: x.index, label: x.prompt || x.key || undefined,
          reason: when >= 0 && when < last ? `${reason}; the conversation ends with ${name(beats[when].id)}` : reason,
        });
      }
    }
    if (tracked) {
      const inStory = new Set(onBeat.flatMap((s) => [...s]));
      const visited = new Set(openAt.flatMap((s) => [...s]));
      // A district or building that only holds a place of a beat is not itself a dead end.
      const dead = (id: string): boolean => !within(id).some((x) => visited.has(x));
      const nowhere = (id: string): boolean => !within(id).some((x) => inStory.has(x));
      for (const id of places) {
        if (!dead(id)) continue;
        const parent = ref(get(id)?.parent, 'locations');
        if (nowhere(id)) {
          never.push({ kind: 'location', id, reason: parent && places.has(parent) && nowhere(parent) ? `is inside ${name(parent)}, which is in no beat` : 'is in no beat' });
        } else if (inStory.has(id)) {
          // It is one of a beat's places and stays locked every time.
          let i = last;
          while (i > 0 && !onBeat[i].has(id)) i--;
          const root = lockedAt[i].get(id) ?? id;
          const list = keys.get(root) ?? [];
          const late = list.filter((k) => since(k.key) < Infinity).sort((a, b) => since(a.key) - since(b.key))[0];
          const lock = late ? `is locked until ${name(late.by)} is done, and is in no beat after that` : `is locked, and ${list.length ? name(list[0].by) : 'what unlocks it'} is never done`;
          never.push({ kind: 'location', id, reason: root === id ? lock : `is inside ${name(root)}, which ${lock}` });
        }
      }
    }
  }

  return {
    tracked, beats: steps, never, blockerCount: steps.reduce((n, s) => n + s.blockers.length, 0),
    obtained: new Map([...got].filter(([id]) => alive.has(id))),
  };
}
