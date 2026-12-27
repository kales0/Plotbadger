// One beat as the player lives it: the places it has, what the camera shows them, who they can talk to, what they can find and
// solve, what comes out, and what they need before the story moves on.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { PlayBeat, PlayExchange, PlayNeed, Playthrough } from '../../../shared/playthrough.ts';
import { ConnectionList, connectionGroups, countConnections, EntityChip, EntityPicker, EntitySheet, FieldEditor, FieldNotes, MarkdownEditor, PickContext, quickCreate, RefsField, ReviewBanner, ReviewDot, Slide, StatusSelect, useFlash, usePickListed } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useFieldChanges, useReviewing } from '../../lib/changes.ts';
import { setPref, usePref } from '../../lib/prefs.ts';
import { showEntry } from '../../lib/home.ts';
import { navigate, setQuery } from '../../lib/router.ts';
import { isVisible, patchEntity, useEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { CinematicNote } from '../../story/CinematicNote.tsx';
import { CINEMATIC, cinematicPreset, useCinematics } from '../../story/cinematics.ts';
import { Button, Chip, Icon, IconButton, OptionSelect, Section } from '../../ui/index.ts';
import { Chain, hasChain } from './Chain.tsx';
import { cinematicsAt, listWith, liveEntity, nameOf, patch, setList, thingUse } from './data.ts';
import { EntryRow, ExpandAll } from './Entry.tsx';
import type { OpenSet } from './Entry.tsx';
import { fixesFor } from './fixes.ts';
import { Scene } from './Scene.tsx';
import type { SceneBlock, SceneTile } from './Scene.tsx';

const ROLES = COLLECTION_BY_KEY.items.fields.find((f) => f.key === 'role')?.options ?? [];
const WEIGHT = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')!;
const REQUIRABLE: CollectionKey[] = ['items', 'clues', 'puzzles', 'dialogues', 'secrets'];
const PLACES: CollectionKey[] = ['locations'];
const PEOPLE: CollectionKey[] = ['characters'];
const SECRETS: CollectionKey[] = ['secrets'];
/** Shown elsewhere on the page, so left out of the beat's own text. */
const BEAT_OMIT = ['name', 'story', 'act', 'summary', 'status', 'weight', 'locations', 'characters', 'reveals', 'requires'];
/** What an agent changed is said in the beat's heading, and the board draws what is around the beat, so the opened details show neither again. */
const SHEET_OMIT = [...BEAT_OMIT, 'review', 'picture'];
/** `empty` stands where the line will be, until it is written. */
const EXCHANGE: Record<string, { icon: string; hue: Hue; label: string; empty: string }> = {
  ask: { icon: 'MessageCircle', hue: 'sky', label: 'Ask', empty: 'What the player asks is not written yet.' },
  show: { icon: 'Package', hue: 'butter', label: 'Show an item', empty: 'What the player shows is not written yet.' },
  recall: { icon: 'Search', hue: 'coral', label: 'Recall a fact', empty: 'What the player recalls is not written yet.' },
  npc: { icon: 'UserRound', hue: 'peach', label: 'They speak first', empty: 'What they say is not written yet.' },
};
/** The section that lists entries of a collection, by the key its fold is remembered under. */
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const SECTION_OF: Partial<Record<CollectionKey, string>> = { locations: 'places', cinematics: 'cinematics', dialogues: 'talk', items: 'find', clues: 'find', puzzles: 'puzzles', secrets: 'out' };

const SECTIONS = ['places', 'cinematics', 'talk', 'find', 'puzzles', 'out', 'move', 'also'];

/** Which sections of the page are unfolded, as each of them remembers it. */
function useOpenSections(): Record<string, boolean> {
  const open: Record<string, boolean> = {};
  // The list never changes, so the same hooks run in the same order every time.
  for (const key of SECTIONS) open[key] = usePref<boolean | null>(`section.play.${key}`, null)[0] ?? true;
  return open;
}

/** One section of the page, with what is needed to lay it out beside the others. */
interface Part {
  key: string;
  node: ReactNode;
  /** About how tall it is, in lines of text. Rows that are opened are not counted, so opening one moves nothing. */
  lines: number;
  /** It draws a chain, which needs the whole width. */
  wide: boolean;
}

/**
 * The sections in two stacks side by side, each stack filled from the top. They are dealt out so that the two
 * stacks end as close in height as the estimates allow, which can put a long section at the head of the right
 * stack with shorter ones from after it on the left. Each stack keeps the page's order. A wide section goes
 * across both and starts a new pair of stacks under it. On a narrow pane there is one column in the page's order
 * (the style sheet reads each section's place from `order`).
 */
function packSections(parts: Part[]): ReactNode[] {
  const out: ReactNode[] = [];
  let run: Part[] = [];
  const flush = () => {
    if (!run.length) return;
    // One section alone has nothing to stand beside.
    if (run.length === 1) { out.push(run[0].node); run = []; return; }
    const total = run.reduce((n, p) => n + p.lines, 0);
    // Every way of dealing them out, as a number whose bits say which go right. The first section always starts the left stack.
    let best = { right: 0, taller: Infinity, turns: Infinity };
    for (let right = 0; right < 1 << run.length; right += 2) {
      const onRight = (i: number): boolean => ((right >> i) & 1) === 1;
      const height = run.reduce((n, p, i) => (onRight(i) ? n + p.lines : n), 0);
      const taller = Math.max(height, total - height);
      // Of two that come out the same, the one that keeps neighbours together: how often the page's order changes sides.
      const turns = run.filter((_, i) => i > 0 && onRight(i) !== onRight(i - 1)).length;
      if (taller < best.taller || (taller === best.taller && turns < best.turns)) best = { right, taller, turns };
    }
    const stack = (side: boolean) => run.flatMap((p, i) => ((((best.right >> i) & 1) === 1) === side
      ? [<div key={p.key} className="play-part" style={{ order: parts.indexOf(p) }}>{p.node}</div>] : []));
    out.push(
      <div key={`beside-${run[0].key}`} className="play-cols">
        <div className="play-col">{stack(false)}</div>
        <div className="play-col">{stack(true)}</div>
      </div>,
    );
    run = [];
  };
  for (const p of parts) {
    if (!p.wide) { run.push(p); continue; }
    flush();
    out.push(p.node);
  }
  flush();
  return out;
}

function Needs({ needs, reason }: { needs: PlayNeed[]; reason?: string }) {
  if (!needs.length) return reason ? <span>{reason}</span> : null;
  return <>{needs.map((n) => <span key={n.id} className="play-need"><EntityChip id={n.id} /> {n.reason}</span>)}</>;
}

/** Everything that asks for this entry somewhere: the line forward in the story. */
function NeededFor({ id, here }: { id: string; here: string }) {
  const index = useIndex();
  const users = useMemo(() => [...new Set((index.in.get(id) ?? []).filter((e) => e.rel === 'requires').map((e) => e.from))]
    .filter((x) => x !== here && index.byId.get(x)?.status !== 'cut' && isVisible(index.byId.get(x)!)), [index, id, here]);
  if (!users.length) return null;
  return <><Icon name="ArrowRight" size="sm" /> needed for {users.map((x) => <EntityChip key={x} id={x} outline />)}</>;
}

function ExchangeLine({ x, siblings }: { x: PlayExchange; siblings: PlayExchange[] }) {
  const look = EXCHANGE[x.kind] ?? EXCHANGE.ask;
  const raw = liveEntity(x.dialogue)?.nodes;
  const nodes = Array.isArray(raw) ? (raw as unknown[]) : [];
  let depth = 0;
  for (let cur: PlayExchange | undefined = x; cur && depth < 6;) {
    const follows = asString((nodes[cur.index] as { follows?: unknown } | null | undefined)?.follows);
    const before: PlayExchange | undefined = follows ? siblings.find((s) => s.key === follows) : undefined;
    if (!before || before === cur) break;
    depth++;
    cur = before;
  }
  const rename = (prompt: string) => {
    const now = liveEntity(x.dialogue)?.nodes;
    if (!Array.isArray(now)) return undefined;
    return patchEntity(x.dialogue, { nodes: now.map((n: unknown, i) => (i === x.index ? { ...(n as object), prompt } : n)) });
  };
  return (
    <li className={cx('play-say', `is-${x.state}`)} style={{ marginLeft: `${depth * 1.5}rem` }}>
      <span className="play-say-icon" data-hue={x.state === 'locked' ? 'slate' : look.hue} aria-hidden><Icon name={x.state === 'locked' ? 'Lock' : look.icon} size="sm" /></span>
      <span className="play-say-kind meta">{x.state === 'locked' ? `Locked: ${look.label.toLowerCase()}` : look.label}</span>
      <div className="grow">
        <MarkdownEditor key={`${x.dialogue}${x.index}`} singleLine value={x.prompt} placeholder={look.empty} label={look.label} onChange={rename} />
        {x.state === 'locked' && <div className="play-line-note meta">{x.needs.length ? <>needs <Needs needs={x.needs} /></> : x.reason}</div>}
        {x.gives.length > 0 && <div className="play-line-note meta">gives {x.gives.map((id) => <EntityChip key={id} id={id} />)}</div>}
      </div>
    </li>
  );
}

function Exchanges({ list }: { list: PlayExchange[] }) {
  const [all, setAll] = useState(false);
  const old = list.filter((x) => x.state === 'open').length;
  const shown = all ? list : list.filter((x) => x.state !== 'open');
  return (
    <div className="en-under">
      <ul className="play-says">{shown.map((x) => <ExchangeLine key={x.index} x={x} siblings={list} />)}</ul>
      {old > 0 && <Button size="sm" variant="ghost" icon={all ? 'ChevronUp' : 'ChevronDown'} onClick={() => setAll(!all)}>{all ? 'Only what is new or locked' : `${old} possible since earlier`}</Button>}
    </div>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return <div className="play-group"><p className="label play-group-label">{label}</p>{children}</div>;
}

export function BeatPane({ play, step, open, onGo, onHideList, actNumber, show, onShown }: {
  play: Playthrough; step: PlayBeat; open: OpenSet; onGo: (id: string) => void;
  /** Given while the list of beats is on show beside this. */
  onHideList?: () => void;
  /** The number the beat's act has in the story, as on the Flow page. */
  actNumber?: number;
  /** An entry of this beat that another page sent her here to read. */
  show?: string;
  /** Called once that entry has been brought into view. */
  onShown?: () => void;
}) {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const { beat } = step;
  const id = beat.id;
  const flash = useFlash(id);
  const act = useEntity(step.act);
  const allCinematics = useCinematics();
  const cinematics = useMemo(() => cinematicsAt(step, allCinematics).all.map((c) => c.id), [step, allCinematics]);
  // What an agent wrote into a field that only the details show must not stay folded away while she reviews.
  const reviewing = useReviewing();
  const isNew = useBadger((s) => s.review[id]?.kind === 'created');
  const changes = useFieldChanges(id);
  const unseen = reviewing && (isNew || [...changes.keys()].some((key) => !BEAT_OMIT.includes(key)));
  const [chosen, setDetails] = useState<boolean | null>(null);
  const details = chosen ?? unseen;
  const pane = useRef<HTMLDivElement>(null);
  /** A picture on the board to open. `n` goes up with every asking, so the same one can be asked for again. */
  const [pick, setPick] = useState<{ id: string; n: number } | undefined>(undefined);
  const unfolded = useOpenSections();
  const prev = play.beats[step.index - 1]?.beat;
  const next = play.beats[step.index + 1]?.beat;
  const name = (x: string) => nameOf(index, x);
  /** The beat's own places, as written on it. */
  const at = asStrings(beat.locations);
  /** The places the beat has: its own, or for a moment without any, those of the beat it is part of. */
  const stage = step.places;
  const firstPlace = stage[0];
  const ownBranches = asStrings(beat.branches);
  const branch: Preset = !activeBranch && ownBranches.length ? { branches: ownBranches } : {};

  const make = (type: CollectionKey, preset: Preset) => { void quickCreate(type, { ...branch, ...preset }).then((e) => { if (e) open.add([e.id]); }); };
  const row = (x: string, extra: Partial<Parameters<typeof EntryRow>[0]> = {}) => <EntryRow key={x} id={x} open={open.has(x)} onToggle={() => open.toggle(x)} {...extra} />;
  const since = (x: string): string | undefined => { const got = play.obtained.get(x); return got && got.index < step.index ? got.beat : undefined; };

  // ── places ──
  const ancestry = (x: string): string[] => {
    const out = [x];
    for (let up = asString(index.byId.get(x)?.parent); up && !out.includes(up); up = asString(index.byId.get(up)?.parent)) out.push(up);
    return out;
  };
  const lockOf = (x: string) => step.lockedPlaces.find((l) => l.id === x);
  /** Places inside one of the beat's places that have a lock of their own. */
  const lockedInside = step.lockedPlaces.filter((l) => !l.inside && !stage.includes(l.id)).map((l) => l.id);
  const parentNote = (x: string) => { const up = asString(index.byId.get(x)?.parent); return up ? <>in <EntityChip id={up} outline /></> : undefined; };
  const placeRow = (x: string) => {
    const lock = lockOf(x);
    const by = lock?.by;
    const up = asString(index.byId.get(x)?.parent);
    // A locked room that is not itself one of the beat's places says which of them it is in.
    const where = lock && !lock.inside && !stage.includes(x) && up ? <>in <EntityChip id={up} outline />, </> : null;
    return row(x, {
      ...(lock ? { icon: 'Lock', hue: 'slate' as const } : {}),
      aside: (
        <>
          {lock && <Chip hue="coral" icon="Lock">Locked</Chip>}
          {at.includes(x) && <IconButton icon="X" size="sm" label={`${name(x)} is no longer one of this beat's places`} onClick={() => patch(id, { locations: listWith(id, 'locations', [], [x]) })} />}
        </>
      ),
      note: !lock ? parentNote(x)
        : lock.inside ? <>in <EntityChip id={lock.inside} outline />, which is locked{by ? <> until <EntityChip id={by} outline /> is done</> : ', and nothing unlocks it in this beat'}</>
          : by ? <>{where}until <EntityChip id={by} outline /> is done</> : <>{where}nothing unlocks it in this beat</>,
    });
  };

  // ── finds ──
  const useChip = (x: string): ReactNode => { const use = thingUse(x, step, index); return use ? <Chip hue={use.hue}>{use.label}</Chip> : null; };
  const itemNote = (x: string): ReactNode => {
    const got = play.obtained.get(x);
    if (!got) return undefined;
    const from = got.from ? <EntityChip id={got.from} outline /> : null;
    const how = got.how === 'location' ? <>at {from}</> : got.how === 'protagonist' ? <>carried by {from}</> : got.how === 'puzzle' ? <>from solving {from}</>
      : got.how === 'exchange' ? <>from {from}</> : got.how === 'item' ? <>on {from}</> : got.how === 'deduction' ? <>deduced from {asStrings(index.byId.get(x)?.derivedFrom).map((c) => <EntityChip key={c} id={c} outline />)}</> : null;
    return <>{useChip(x)}{how}<NeededFor id={x} here={id} /></>;
  };
  const role = (x: string) => <OptionSelect label="Story role" placeholder="Role" value={asString(index.byId.get(x)?.role) || undefined} options={ROLES} onChange={(v) => patch(x, { role: v ?? null })} />;
  const tied = useMemo(() => {
    const live = (e: Entity | undefined): e is Entity => !!e && e.status !== 'cut' && isVisible(e);
    const ids = [
      ...asStrings(beat.items), ...asStrings(beat.clues),
      ...index.byType.items.filter((e) => e.obtainedIn === id).map((e) => e.id), ...index.byType.clues.filter((e) => e.beat === id).map((e) => e.id),
    ];
    return [...new Set(ids)].filter((x) => live(index.byId.get(x)));
    // activeBranch: isVisible reads it from the store.
    // eslint-disable-next-line
  }, [beat, index, id, activeBranch]);
  const already = tied.filter((x) => since(x));
  const notYet = tied.filter((x) => (play.obtained.get(x)?.index ?? Infinity) > step.index);
  const whyNot = (x: string): ReactNode => {
    const got = play.obtained.get(x);
    return got ? <>not within reach until <EntityChip id={got.beat} outline /></> : play.never.find((f) => f.id === x)?.reason ?? 'never within reach';
  };

  /** Everything that comes within reach here: one picture each on the board, so the two numbers are the same. */
  const found = [...step.itemsNowObtainable, ...step.cluesNowObtainable, ...step.flavorNowObtainable];
  const finds = found.length;
  const puzzles = step.puzzlesNowSolvable.length + step.puzzlesWaiting.length;
  const people = [...new Set(step.dialogues.map((d) => d.character ?? ''))];
  const met = step.requirements.filter((r) => r.met).length;
  const keys = [...new Set([
    ...stage, ...lockedInside, ...cinematics, ...step.dialogues.map((d) => d.id), ...step.itemsNowObtainable, ...step.cluesNowObtainable, ...step.flavorNowObtainable, ...already, ...notYet,
    ...step.puzzlesNowSolvable, ...step.puzzlesWaiting.map((p) => p.id), ...step.secretsRevealed, ...step.requirements.filter((r) => index.byId.has(r.id)).map((r) => `need:${r.id}`),
  ])];

  // ── how things hang together, in a few words ──
  const exists = (x: string) => index.byId.has(x);
  const usersOf = (x: string): string[] => [...new Set((index.in.get(x) ?? []).filter((e) => e.rel === 'requires').map((e) => e.from))]
    .filter((u) => { const user = index.byId.get(u); return u !== id && !!user && user.status !== 'cut' && isVisible(user); });
  const derivedOf = (x: string): string[] => asStrings(index.byId.get(x)?.derivedFrom).filter(exists);
  const puzzleUses = (x: string): string[] => [...asStrings(index.byId.get(x)?.requiresItems), ...asStrings(index.byId.get(x)?.requiresPuzzles)];
  const puzzleGives = (x: string): string[] => asStrings(index.byId.get(x)?.unlocks);
  /** "needs the key, unlocks the gate": one line for under a picture. */
  const relation = (...parts: [word: string, ids: string[]][]): string | undefined => parts.flatMap(([word, ids]) => {
    const known = [...new Set(ids)].filter(exists).map(name);
    return known.length ? [`${word} ${known.length > 3 ? `${known.slice(0, 3).join(', ')} and ${known.length - 3} more` : known.join(', ')}`] : [];
  }).join(', ') || undefined;

  // ── what else is tied to this beat ──
  const talkers = people.filter(Boolean);
  /** Everything the page draws in a place of its own. It is left out of the list of what else is on the beat. */
  const drawnKey = [...new Set([step.act ?? '', prev?.id ?? '', next?.id ?? '', ...asStrings(beat.characters), ...talkers, ...keys.map((k) => k.replace(/^need:/, ''))])].filter(Boolean).join(' ');
  const also = useMemo(() => connectionGroups(id, index, { except: drawnKey.split(' ') }), [id, index, drawnKey]);
  const alsoIds = also.flatMap((g) => g.items.map((c) => c.id));
  // The opened details then have no connected entry left to repeat. The same array for as long as it holds the same ids.
  const listedKey = [drawnKey, ...alsoIds].join(' ');
  const listed = useMemo(() => listedKey.split(' ').filter(Boolean), [listedKey]);

  // ── the beat in pictures, place by place ──
  const scene = (() => {
    const blocks: SceneBlock[] = stage.map((x) => ({ place: x, note: lockOf(x) ? 'Locked' : 'Takes place here', people: [], things: [], puzzles: [] }));
    const nowhere: SceneBlock = { people: [], things: [], puzzles: [] };
    /** The block of a place: its own, or the one of a place it is inside of. What is anywhere else is at none of the beat's places. */
    const blockOf = (place: string): SceneBlock => {
      if (!place || !exists(place)) return nowhere;
      return ancestry(place).map((u) => blocks.find((k) => k.place === u)).find(Boolean) ?? nowhere;
    };
    const put = (list: 'people' | 'things' | 'puzzles', place: string, tile: SceneTile) => {
      const into = blockOf(place)[list];
      if (!into.some((t) => t.id === tile.id)) into.push(tile);
    };
    const field = (x: string, key: string) => asString(index.byId.get(x)?.[key]);
    const where = (x: string, key: string) => { const got = play.obtained.get(x); return field(x, key) || (got?.how === 'location' ? got.from ?? '' : ''); };
    const useNote = (x: string, kind: string) => { const use = thingUse(x, step, index); return use ? `${kind} · ${use.label.toLowerCase()}` : kind; };
    const player = (who: string) => (index.byId.get(who)?.role === 'protagonist' ? { tag: 'Player' } : {});

    // A conversation is with a person, who stands among the people, or with a computer or other interactable, which
    // stands among the things.
    const isThing = (x: string) => index.byId.get(x)?.type === 'interactables';
    for (const d of step.dialogues) {
      if (!d.character) continue;
      if (isThing(d.character)) put('things', d.location ?? field(d.character, 'location'), { id: d.character, note: 'Can be used' });
      else put('people', d.location ?? '', { id: d.character, note: 'Can talk', ...player(d.character) });
    }
    // An interactable with nothing to open yet is still there to be seen in its place.
    for (const e of index.byType.interactables ?? []) {
      const at = asString(e.location);
      if (e.status !== 'cut' && at && ancestry(at).some((u) => blocks.some((k) => k.place === u))) put('things', at, { id: e.id, note: field(e.id, 'kind') ? capital(field(e.id, 'kind').replace(/-/g, ' ')) : 'Interactable' });
    }
    // Someone in the beat without a conversation stands where they usually are, or in the only place there is.
    for (const who of asStrings(beat.characters).filter(exists)) {
      if (talkers.includes(who)) continue;
      const home = field(who, 'home');
      put('people', home && ancestry(home).some((u) => blocks.some((k) => k.place === u)) ? home : blocks.length === 1 ? blocks[0].place ?? '' : '', { id: who, ...player(who) });
    }
    // An item is called what its Story role says. One without a role is an item, not a key item.
    const itemKind = (x: string) => (field(x, 'role') === 'key' ? 'Key item' : field(x, 'role') === 'optional' ? 'Optional item' : 'Item');
    for (const x of step.itemsNowObtainable) put('things', where(x, 'location'), { id: x, note: useNote(x, itemKind(x)), relation: relation(['needed for', usersOf(x)]) });
    for (const x of step.cluesNowObtainable) put('things', where(x, 'foundAt'), { id: x, note: useNote(x, 'Key intel'), relation: relation(['deduced from', derivedOf(x)], ['needed for', usersOf(x)]) });
    for (const x of step.flavorNowObtainable) put('things', where(x, 'location'), { id: x, note: 'To look at' });
    for (const x of step.puzzlesNowSolvable) put('puzzles', field(x, 'location'), { id: x, note: 'Can be solved', relation: relation(['needs', puzzleUses(x)], ['unlocks', puzzleGives(x)]) });
    for (const p of step.puzzlesWaiting) put('puzzles', field(p.id, 'location'), { id: p.id, note: 'Waiting', relation: relation(['needs', p.needs.length ? p.needs.map((n) => n.id) : puzzleUses(p.id)], ['unlocks', puzzleGives(p.id)]) });
    // A beat that is set nowhere yet still gets a block, where a place can be chosen.
    return nowhere.people.length + nowhere.things.length + nowhere.puzzles.length || !blocks.length ? [...blocks, nowhere] : blocks;
  })();

  /** `lines`: about how many lines of text the body takes. `wide`: it draws a chain. Both only count while the section is unfolded. */
  const section = (key: string, title: string, icon: string, hue: Hue, count: number, hint: string, actions: ReactNode, body: ReactNode, lines = 0, wide = false): Part => {
    const shown = !!body && unfolded[key] !== false;
    return {
      key, lines: 1 + (shown ? lines : 0), wide: shown && wide,
      node: <Section key={key} className={cx('play-section', !body && 'is-empty')} title={title} icon={icon} hue={hue} count={count} hint={hint} actions={actions} collapsible={!!body} prefKey={`play.${key}`}>{body}</Section>,
    };
  };
  const chained = (ids: string[]): boolean => ids.some((x) => hasChain(index, x, step));
  /** The lines of a conversation that are on show before anything is unfolded. */
  const said = step.dialogues.reduce((n, d) => n + 2 + d.exchanges.filter((x) => x.state !== 'open').length + (d.exchanges.some((x) => x.state === 'open') ? 1 : 0), 0);
  const list = (ids: string[]) => ids.map(name).join(', ');

  // ── an entry another page sent her here to read ──
  const onBoard = scene.flatMap((b) => [...(b.place ? [b.place] : []), ...[...b.people, ...b.things, ...b.puzzles].map((t) => t.id)]);
  const latest = useRef({ keys, onBoard, alsoIds, open, onShown, onGo, play });
  latest.current = { keys, onBoard, alsoIds, open, onShown, onGo, play };

  // ── a click on another entry's name anywhere in the pane ──
  // She is reading this beat, so the click must not take her away from it when the entry can be read here.
  const elsewhere = useCallback((other: string) => {
    const now = latest.current;
    // Another beat of the story is read on this page, as if it were picked in the list. Anything else has a page of its own.
    if (now.play.beats.some((s) => s.beat.id === other)) now.onGo(other); else showEntry(other);
  }, []);
  // An entry under "Also on this beat" opens in that list.
  const { pick: pickListed, reveal } = usePickListed(also, elsewhere);
  const pickHere = useCallback((other: string) => {
    const now = latest.current;
    // One with a row or a picture on this page opens there, the way an address that names it opens it.
    if (now.keys.includes(other) || now.keys.includes(`need:${other}`) || now.onBoard.includes(other)) { setQuery({ open: other }); return; }
    // The list has to be unfolded for its row to open.
    if (now.alsoIds.includes(other)) setPref('section.play.also', true);
    pickListed(other);
  }, [pickListed]);
  const revealListed = useRef(pickListed);
  revealListed.current = pickListed;

  useEffect(() => {
    if (!show) return;
    const now = latest.current;
    const type = liveEntity(show)?.type;
    // Its row, in the section where entries of its kind are listed, or among what the beat asks for.
    const fold = now.keys.includes(show) ? type && SECTION_OF[type] : now.keys.includes(`need:${show}`) ? 'move' : undefined;
    const listedAlso = !fold && now.alsoIds.includes(show);
    now.open.add(fold === 'move' ? [show, `need:${show}`] : [show]);
    if (fold) setPref(`section.play.${fold}`, true);
    // Someone on the board has no row: their picture opens instead.
    else if (now.onBoard.includes(show)) setPick((was) => ({ id: show, n: (was?.n ?? 0) + 1 }));
    else if (listedAlso) setPref('section.play.also', true);
    // Once the row has slid open, so that it is brought to where it stays.
    const timer = window.setTimeout(() => {
      const find = (attribute: string) => pane.current?.querySelector(`[${attribute}="${CSS.escape(show)}"]`);
      const target = find('data-entry') ?? find('data-tile');
      // To the top, with the room the style sheet leaves above it: an opened row can be taller than the pane, and its name is what she looks for.
      target?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      // The list of what else is on the beat opens its own row and brings it into view.
      if (!target && listedAlso) revealListed.current(show);
      latest.current.onShown?.();
    }, 260);
    return () => window.clearTimeout(timer);
  }, [show]);

  return (
    <PickContext.Provider value={pickHere}>
    <div className="play-pane" key={id} ref={pane}>
      <header className={cx('play-head', flash && 'flash')}>
        <div className="row wrap">
          {onHideList && <IconButton icon="PanelLeftClose" size="sm" label="Hide the list of beats" onClick={onHideList} />}
          <span className="meta">{act ? `${actNumber ? `${actNumber}. ` : ''}${asString(act.name) || act.id} · ` : ''}Beat {step.index + 1} of {play.beats.length}</span>
          <ReviewDot id={id} />
          <span className="spacer" />
          <ExpandAll keys={keys} open={open} />
          <IconButton icon="Route" size="sm" label="Show on Flow" onClick={() => navigate('outline', undefined, { beat: id })} />
          <IconButton icon="ArrowLeft" size="sm" label={prev ? `Previous: ${asString(prev.name)}` : 'This is the first beat'} disabled={!prev} onClick={() => prev && onGo(prev.id)} />
          <IconButton icon="ArrowRight" size="sm" label={next ? `Next: ${asString(next.name)}` : 'This is the last beat'} disabled={!next} onClick={() => next && onGo(next.id)} />
        </div>
        <MarkdownEditor singleLine className="head" value={beat.name} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} />
        <MarkdownEditor value={beat.summary} label="Summary" placeholder="Summary…" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
        <div className="en-facts">
          <FieldEditor def={WEIGHT} value={beat.weight} onChange={(v) => patchEntity(id, { weight: v ?? null })} placeholder="Weight" />
          <StatusSelect status={beat.status} onChange={(status) => patch(id, { status })} />
          <span className="en-fact"><span className="meta">At</span><RefsField to={PLACES} value={beat.locations} onChange={(ids) => setList(id, 'locations', ids)} placeholder="Place" /></span>
          <span className="en-fact"><span className="meta">With</span><RefsField to={PEOPLE} value={beat.characters} onChange={(ids) => setList(id, 'characters', ids)} placeholder="Character" /></span>
        </div>
        <FieldNotes id={id} keys={BEAT_OMIT} />
        <ReviewBanner id={id} />
        <div><Button size="sm" variant="ghost" icon={details ? 'ChevronDown' : 'ChevronRight'} aria-expanded={details} onClick={() => setDetails(!details)}>Everything about this beat</Button></div>
        <Slide open={details}><EntitySheet id={id} omit={SHEET_OMIT} marked={BEAT_OMIT} listed={listed} /></Slide>
      </header>

      <Scene blocks={scene} pick={pick} noPlace={stage.length ? undefined : (
        <EntityPicker multi to={PLACES} value={at} createPreset={branch} onChange={(ids) => setList(id, 'locations', ids)}
          trigger={(p) => <button type="button" className="scene-setplace" {...p}><Icon name="MapPin" size="lg" /><span>Set where this beat takes place</span></button>} />
      )} />

      <div className="play-sections">{packSections([
      section('places', 'Places', 'MapPin', 'mint', stage.length, list(stage),
        <EntityPicker multi to={PLACES} value={at} createPreset={branch} onChange={(ids) => setList(id, 'locations', ids)} trigger={(p) => <Button size="sm" variant="ghost" icon="Plus" {...p}>Add a place</Button>} />,
        <>
          {!play.tracked && <p className="meta play-places-note">No beat has a place yet, so every place counts as reachable in every beat.</p>}
          {play.tracked && !stage.length && <p className="meta play-places-note">This beat has no place, so the player cannot go anywhere during it.</p>}
          {step.placesFrom && <p className="meta play-places-note">This moment has no places of its own. It uses the places of <EntityChip id={step.placesFrom} outline />.</p>}
          {stage.map(placeRow)}
          {lockedInside.map(placeRow)}
        </>, 2 * (stage.length + lockedInside.length) + (!play.tracked || !stage.length || step.placesFrom ? 1 : 0)),

      section('cinematics', CINEMATIC.plural, CINEMATIC.icon, CINEMATIC.hue, cinematics.length, list(cinematics),
        <Button size="sm" variant="ghost" icon="Plus" onClick={() => make('cinematics', cinematicPreset({ beat: id, trigger: 'beat-start' }))}>Add a cinematic</Button>,
        cinematics.length > 0 ? cinematics.map((x) => row(x, { note: <CinematicNote id={x} at="beat" /> })) : null, 2 * cinematics.length),

      section('talk', 'NPCs', 'MessagesSquare', 'teal', people.length, talkers.map(name).join(', '),
        <Button size="sm" variant="ghost" icon="Plus" onClick={() => make('dialogues', { beat: id, ...(firstPlace ? { location: firstPlace } : {}) })}>Add a dialogue</Button>,
        step.dialogues.length > 0 ? people.map((who) => (
          <div key={who} className="play-person">
            {who ? <EntityChip id={who} /> : <span className="meta">With no one yet</span>}
            {step.dialogues.filter((d) => (d.character ?? '') === who).map((d) => row(d.id, {
              note: d.location ? <>at <EntityChip id={d.location} outline /></> : undefined,
              aside: <Button size="sm" variant="ghost" icon="Network" onClick={() => navigate('dialogue', d.id)}>Tree</Button>,
              children: d.exchanges.length ? <Exchanges list={d.exchanges} /> : <p className="en-under meta">No exchanges yet</p>,
            }))}
          </div>
        )) : null, people.length + said),

      section('find', 'Items & intel', 'Package', 'butter', finds, list(found),
        <>
          <Button size="sm" variant="ghost" icon="Plus" onClick={() => make('items', { obtainedIn: id, ...(firstPlace ? { location: firstPlace } : {}) })}>Add an item</Button>
          <Button size="sm" variant="ghost" icon="Plus" onClick={() => make('clues', { beat: id, ...(firstPlace ? { foundAt: firstPlace } : {}) })}>Add intel</Button>
        </>,
        finds + already.length + notYet.length > 0 ? (
          <>
            {step.itemsNowObtainable.length > 0 && <Group label="Items">{step.itemsNowObtainable.map((x) => row(x, { aside: role(x), note: itemNote(x) }))}</Group>}
            {step.cluesNowObtainable.length > 0 && (
              <Group label="Key intel">
                {step.cluesNowObtainable.map((x) => row(x, { note: itemNote(x) ?? useChip(x), children: derivedOf(x).length > 0 ? <Chain id={x} step={step} play={play} /> : undefined }))}
              </Group>
            )}
            {notYet.length > 0 && <Group label="Belongs to this beat, out of reach">{notYet.map((x) => row(x, { icon: 'Lock', hue: 'slate', note: whyNot(x) }))}</Group>}
            {already.length > 0 && <Group label="Belongs to this beat, within reach since earlier">{already.map((x) => row(x, { quiet: true, note: <>since <EntityChip id={since(x)!} outline /></> }))}</Group>}
            {step.flavorNowObtainable.length > 0 && <Group label="Just to look at">{step.flavorNowObtainable.map((x) => row(x, { quiet: true, aside: role(x), note: itemNote(x) }))}</Group>}
          </>
        ) : null, 2 * (finds + already.length + notYet.length) + 4, chained(step.cluesNowObtainable.filter((x) => derivedOf(x).length > 0))),

      section('puzzles', 'Puzzles', 'Puzzle', 'sky', puzzles, list([...step.puzzlesNowSolvable, ...step.puzzlesWaiting.map((p) => p.id)]),
        <Button size="sm" variant="ghost" icon="Plus" onClick={() => make('puzzles', { beat: id, ...(firstPlace ? { location: firstPlace } : {}) })}>Add a puzzle</Button>,
        puzzles > 0 ? (
          <>
            {step.puzzlesNowSolvable.map((x) => {
              const gives = asStrings(index.byId.get(x)?.unlocks);
              const uses = asStrings(index.byId.get(x)?.requiresItems);
              return row(x, {
                aside: <Chip hue="mint" icon="Check">Can be solved</Chip>,
                note: uses.length + gives.length > 0 ? <>{uses.length > 0 && <>with {uses.map((u) => <EntityChip key={u} id={u} outline />)}</>}{gives.length > 0 && <><Icon name="ArrowRight" size="sm" /> unlocks {gives.map((g) => <EntityChip key={g} id={g} outline />)}</>}</> : undefined,
                children: <Chain id={x} step={step} play={play} />,
              });
            })}
            {step.puzzlesWaiting.map((p) => row(p.id, { aside: <Chip hue="slate" icon="Lock">Waiting</Chip>, note: p.needs.length ? <>needs <Needs needs={p.needs} /></> : p.reason, children: <Chain id={p.id} step={step} play={play} /> }))}
          </>
        ) : null, 2 * puzzles, chained([...step.puzzlesNowSolvable, ...step.puzzlesWaiting.map((p) => p.id)])),

      section('out', 'Reveals', 'KeyRound', 'rose', step.secretsRevealed.length, list(step.secretsRevealed),
        <EntityPicker multi to={SECRETS} value={asStrings(beat.reveals)} createPreset={{ ...branch, revealBeat: id }} onChange={(ids) => setList(id, 'reveals', ids)} trigger={(p) => <Button size="sm" variant="ghost" icon="Plus" {...p}>Reveal a secret</Button>} />,
        step.secretsRevealed.length > 0 ? step.secretsRevealed.map((x) => {
          const got = play.obtained.get(x);
          return row(x, { note: <>{got && (got.how === 'exchange' || got.how === 'puzzle') && got.from ? <>from <EntityChip id={got.from} outline /></> : null}<NeededFor id={x} here={id} /></> });
        }) : null, 2 * step.secretsRevealed.length),

      section('move', 'Needed to move on', 'Flag', 'lavender', step.requirements.length, `${met} of ${step.requirements.length} in hand`,
        <EntityPicker multi to={REQUIRABLE} value={asStrings(beat.requires)} createPreset={branch} onChange={(ids) => setList(id, 'requires', ids)} trigger={(p) => <Button size="sm" variant="ghost" icon="Plus" {...p}>Require something</Button>} />,
        step.requirements.length > 0 ? step.requirements.map((r) => {
          const got = play.obtained.get(r.id);
          return row(r.id, {
            open: open.has(`need:${r.id}`), onToggle: () => open.toggle(`need:${r.id}`),
            icon: r.met ? 'CircleCheck' : 'CircleAlert', hue: r.met ? 'mint' : 'coral',
            aside: <IconButton icon="X" size="sm" label="No longer required" onClick={() => patch(id, { requires: listWith(id, 'requires', [], [r.id]) })} />,
            note: r.met ? (got ? <>in hand since <EntityChip id={got.beat} outline /></> : 'in hand') : r.reason,
            children: (
              <>
                {!r.met && (
                  <div className="en-under row wrap gap-1 play-fixes">
                    {fixesFor(r.id, step, index, play.tracked).slice(0, 3).map((f) => <Button key={f.label} size="sm" icon={f.icon} onClick={f.run}>{f.label}</Button>)}
                  </div>
                )}
                <Chain id={r.id} step={step} play={play} />
              </>
            ),
          });
        }) : null, 2 * step.requirements.length, chained(step.requirements.map((r) => r.id))),

      ...(also.length > 0 ? [section('also', 'Also on this beat', 'Link2', 'slate', countConnections(also), list(alsoIds), null,
        <div data-also><ConnectionList groups={also} of={id} reveal={reveal} /></div>, also.length + 2 * alsoIds.length)] : []),
      ])}</div>

      {next && (
        <button type="button" className="play-next" onClick={() => onGo(next.id)}>
          <span className="meta">Next</span><span className="strong grow truncate">{asString(next.name) || next.id}</span><Icon name="ArrowRight" />
        </button>
      )}
    </div>
    </PickContext.Provider>
  );
}
