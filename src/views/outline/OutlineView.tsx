// The shape of the story: act after act, the beats of each as cards joined by lines (BeatFlow.tsx), and beside them
// what is in the act without a beat. One beat is read and managed in full on the Beats page.
// Dragging only stages a move (staging.ts); nothing is saved until the moves are applied.

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { CollectionKey, Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, MATURITY } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import { EntityActions, EntitySheet, FieldEditor, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash } from '../../entity/index.ts';
import { useFocusTarget, useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { showEntry } from '../../lib/home.ts';
import { guardLeaving, useIsSelected, useRoute } from '../../lib/router.ts';
import { createEntity, patchEntity, useEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asNumber, asString, asStrings, cx, isEmpty, matchScore, plural } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { FocusButton, useFocusedAct } from '../../story/focusActions.tsx';
import { beatsInvolving } from '../../story/appearances.ts';
import { looseEntries, STORY_KINDS } from '../../story/loose.ts';
import { Badge, Button, Chip, EmptyState, Icon, Menu, SearchInput, SegmentedControl, toast, Toolbar, ViewHeader } from '../../ui/index.ts';
import { ActTabs } from './ActTabs.tsx';
import type { ActTab } from './ActTabs.tsx';
import { addKey, AddLine } from './AddLine.tsx';
import type { Adding } from './AddLine.tsx';
import { BeatFlow } from './BeatFlow.tsx';
import type { Look } from './BeatFlow.tsx';
import { BranchDots } from './BeatRow.tsx';
import type { OutlineActions, Step } from './BeatRow.tsx';
import { LooseList, Nowhere } from './LooseRow.tsx';
import type { LooseLook } from './LooseRow.tsx';
import {
  buildOutline, flatten, formatMinutes, inverse, locate, planActMove, planInsert, pruneSections, sortedActs, sumMinutes, tellingRank,
} from './model.ts';
import type { BeatKind, BeatNode, OutlineSection, Patches, Spot } from './model.ts';
import { Pacing } from './Pacing.tsx';
import { ReadingView } from './ReadingView.tsx';
import { LeaveDialog, StagedBar } from './Staged.tsx';
import { attachmentOf, canAttach, countChanges, looseKey, marksOf, moveOf, preview, replay, stage, tidy } from './staging.ts';
import type { Dragged, Drop, Move } from './staging.ts';
import { actOfTab, ALL, NOWHERE, tabOfAct } from './tabs.ts';
import { itemKey, useBeatDrag } from './useBeatDrag.tsx';
import './OutlineView.css';

const NONE: string[] = [];
const NOTHING: Entity[] = [];
const TYPES: CollectionKey[] = ['acts', 'beats'];
const NO_MOVES: Move[] = [];
const NO_BEATS: BeatNode[] = [];
const ACTS = COLLECTION_BY_KEY.acts;
const QUESTION = ACTS.fields.find((f) => f.key === 'question');
/** What the head of an act says itself, or says by where it stands. The drawing of what is around an act would be its own beats, which are the cards below. */
const ON_ACT = ['name', 'status', 'summary', 'question', 'order', 'story', 'picture'];
const WEIGHTS = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')?.options ?? [];

interface Filters { status: string[]; weight: string[]; characters: string[]; locations: string[] }
/** Acts she opened or closed by hand while one act is in focus. Her usual open and closed acts come back afterwards. */
interface FocusFolds { act: string; flipped: string[] }
const NO_FOLDS: FocusFolds = { act: '', flipped: [] };
const NO_FILTERS: Filters = { status: [], weight: [], characters: [], locations: [] };

const toggled = (list: string[], id: string): string[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
const apply = (patches: Patches): Promise<unknown> => Promise.all([...patches].map(([id, patch]) => patchEntity(id, patch)));
const quietly = (p: Promise<unknown>) => { void p.catch(() => undefined); };

function FilterMenu({ label, options, value, onChange }: { label: string; options: { value: string; label: string; hue?: Hue }[]; value: string[]; onChange: (value: string[]) => void }) {
  if (!options.length) return null;
  return (
    <Menu
      label={`Filter by ${label.toLowerCase()}`}
      items={[
        ...options.map((o) => ({ label: <Chip hue={o.hue ?? 'slate'}>{o.label}</Chip>, checked: value.includes(o.value), keepOpen: true, onSelect: () => onChange(toggled(value, o.value)) })),
        ...(value.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => onChange([]) }] : []),
      ]}
      trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>{label}{value.length > 0 && <> <Badge solid>{value.length}</Badge></>}</Button>}
    />
  );
}

interface ActHeadProps {
  id: string; number: number; count: number; others: number; minutes: number | undefined; foldable: boolean; closed: boolean; open: boolean; first: string; detailed: boolean; dots: boolean; faded: boolean;
  /** The beats that stand as cards right below the heading: ids separated by spaces. */
  beats: string;
  /** Kept open by a search or a filter, so it cannot be folded for now. */
  held: boolean;
  canUp: boolean; canDown: boolean; onOpen: (id: string) => void; onFold: (id: string) => void; onMove: (id: string, dir: -1 | 1) => void;
}

const ActHead = memo(function ActHead({ id, number, count, others, minutes, foldable, closed, open, first, beats, held, detailed, dots, faded, canUp, canDown, onOpen, onFold, onMove }: ActHeadProps) {
  const act = useEntity(id);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  // The cards below already show these, so the act's details do not list them a second time.
  const below = useMemo(() => beats.split(' ').filter(Boolean), [beats]);
  // A line that is being written stays until it is left, even while it is empty.
  const [writing, setWriting] = useState('');
  if (!act) return null;
  const away = faded && !selected;
  const holds = <>{plural(count, 'beat')}{others > 0 && ` · ${others} not on a beat`}{minutes !== undefined && ` · ${formatMinutes(minutes)}`}</>;
  const written = (line: string) => (on: boolean) => setWriting((cur) => (on ? line : cur === line ? '' : cur));
  return (
    <header className={cx('ol-act-head', away && 'is-away', flash && 'flash', selected && 'is-selected', act.status === 'cut' && 'is-cut')} data-drop="head" data-act={id} data-first={closed ? '' : first}>
      <span className="ol-act-number strong" aria-hidden>{number}</span>
      {foldable && <button type="button" className="ol-fold" disabled={held} aria-expanded={!closed} aria-label={`${closed ? 'Show' : 'Hide'} the beats of ${asString(act.name) || id}`} onClick={() => onFold(id)}><Icon name="ChevronRight" size="sm" /></button>}
      <div className={cx('grow', away && 'is-unfocused')}>
        <div className="ol-head">
          <div className="ol-name"><MarkdownEditor singleLine value={act.name} className="head ent-name" label="Act name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
          <ReviewDot id={id} />
          {dots && <BranchDots ids={act.branches} />}
          <span className="meta">{holds}</span>
          {act.status !== 'cut' && <FocusButton kind="act" id={id} />}
          <EntityActions id={id} before={[
            { label: 'Move act up', icon: 'ArrowUp', disabled: !canUp, onSelect: () => onMove(id, -1) },
            { label: 'Move act down', icon: 'ArrowDown', disabled: !canDown, onSelect: () => onMove(id, 1) },
          ]} />
          <StatusSelect status={act.status} onChange={(status) => quietly(patchEntity(id, { status }))} />
          <Button variant="ghost" size="sm" iconEnd={open ? 'ChevronUp' : 'ChevronDown'} aria-expanded={open} onClick={() => onOpen(id)}>Details</Button>
        </div>
        {/* An empty line is offered only with the details open: many acts would otherwise be mostly placeholders. */}
        {QUESTION && (open || writing === 'question' || !isEmpty(act.question)) && <FieldEditor def={QUESTION} value={act.question} placeholder={QUESTION.label} onEditingChange={written('question')} onChange={(v) => patchEntity(id, { question: v ?? null })} />}
        {(open || writing === 'summary' || (detailed && !isEmpty(act.summary))) && <MarkdownEditor value={act.summary} className="muted" label="Summary" placeholder="Summary" onEditingChange={written('summary')} onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />}
        <Slide open={open}><div className="ol-sheet"><EntitySheet id={id} omit={ON_ACT} listed={below} dense /></div></Slide>
      </div>
    </header>
  );
});

export default function OutlineView() {
  const saved = useIndex();
  const branch = useBadger((s) => s.activeBranch);

  // ── Moves not applied yet ──
  const [moves, setMoves] = useState<Move[]>(NO_MOVES);
  const [applying, setApplying] = useState(false);
  const staged = useMemo(() => (moves.length ? replay(saved, moves) : null), [saved, moves]);
  /** Everything as the page shows it: what is saved, with the moves on top. */
  const index = useMemo(() => (staged ? preview(staged) : saved), [staged, saved]);
  const marks = useMemo(() => marksOf(staged?.moves ?? NO_MOVES), [staged]);
  const changes = countChanges(staged?.moves ?? NO_MOVES);
  // What they were about may have been deleted since.
  useEffect(() => { if (staged && staged.moves.length < moves.length) setMoves(staged.moves); }, [staged, moves]);
  const stageMove = useCallback((move: Move) => setMoves((cur) => stage(useBadger.getState().index, cur, move)), []);

  const [openIds, setOpenIds] = usePref<string[]>('outline.open', NONE);
  const [foldedIds, setFoldedIds] = usePref<string[]>('outline.folded', NONE);
  const [closedActs, setClosedActs] = usePref<string[]>('outline.closedActs', NONE);
  const [savedFolds, setFolds] = usePref<FocusFolds>('outline.focusFolds', NO_FOLDS);
  const [density, setDensity] = usePref<'titles' | 'summaries'>('outline.density', 'summaries');
  const [showCut, setShowCut] = usePref('outline.cut', false);
  const [reading, setReading] = usePref('outline.reading', false);
  const [savedFilters, setFilters] = usePref<Filters>('outline.filters', NO_FILTERS);
  const filters = useMemo(() => ({ ...NO_FILTERS, ...savedFilters }), [savedFilters]);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search).trim();
  const [spotted, setSpotted] = useState<string | null>(null);
  const spotTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(spotTimer.current), []);

  const scroller = useRef<HTMLDivElement>(null);
  const doc = useRef<HTMLDivElement>(null);
  const tabRow = useRef<HTMLDivElement>(null);

  // ── The outline ──
  const rank = useMemo(() => tellingRank(index), [index]);
  const { byAct, nowhere } = useMemo(() => looseEntries(index, branch), [index, branch]);
  const live = useMemo(() => buildOutline(index, branch, false, rank, byAct), [index, branch, rank, byAct]);
  const withCut = useMemo(() => buildOutline(index, branch, true, rank, byAct), [index, branch, rank, byAct]);
  const full = showCut ? withCut : live;
  const all = useMemo(() => full.flatMap((s) => flatten(s.beats)), [full]);
  /** What is in each act on show without a beat, before filtering. */
  const placed = useMemo(() => new Map(withCut.flatMap((s) => (s.act ? [[s.act.id, (byAct.get(s.act.id) ?? NOTHING).filter((e) => inBranch(e, branch, index))]] : []))), [withCut, byAct, branch, index]);
  const cutCount = useMemo(() => withCut.flatMap((s) => flatten(s.beats)).filter((n) => n.beat.status === 'cut').length
    + new Set([...placed.values()].flat().filter((e) => e.status === 'cut')).size, [withCut, placed]);

  const filtering = !!query || Object.values(filters).some((v) => v.length > 0);
  const matches = useMemo(() => {
    if (!filtering) return null;
    const any = (want: string[], have: string[]) => !want.length || want.some((w) => have.includes(w));
    const needle = query.toLowerCase();
    return new Set(all.map((n) => n.beat).filter((b) => any(filters.status, [asString(b.status) || 'seed']) && any(filters.weight, [asString(b.weight)])
      && any(filters.characters, asStrings(b.characters)) && any(filters.locations, asStrings(b.locations))
      && (!needle || matchScore(query, b.name) >= 25 || [b.summary, b.body].some((t) => asString(t).toLowerCase().includes(needle)))).map((b) => b.id));
  }, [all, filtering, filters, query]);
  /** The same filters for what is not a beat. It has no weight; it goes with a character or place it names. */
  const keeps = useMemo(() => {
    if (!filtering) return () => true;
    const needle = query.toLowerCase();
    return (e: Entity): boolean => {
      const named = [e.id, ...(index.out.get(e.id) ?? []).filter((x) => x.via === 'field').map((x) => x.to)];
      return !filters.weight.length && (!filters.status.length || filters.status.includes(asString(e.status) || 'seed'))
        && [filters.characters, filters.locations].every((want) => !want.length || want.some((w) => named.includes(w)))
        && (!needle || matchScore(query, asString(e.name)) >= 25 || [e.summary, e.body].some((t) => asString(t).toLowerCase().includes(needle)));
    };
  }, [filtering, filters, query, index]);
  const others = useMemo(() => {
    const shown = new Map<string, Entity[]>();
    for (const [act, list] of placed) shown.set(act, list.filter((e) => showCut || e.status !== 'cut'));
    return shown;
  }, [placed, showCut]);
  const also = useMemo(() => new Map([...others].map(([act, list]) => [act, list.filter(keeps)])), [others, keeps]);
  const sections = useMemo(() => (matches ? pruneSections(full, (b) => matches.has(b.id), (act) => !!also.get(act)?.length) : full), [full, matches, also]);

  const [savedKinds, setKinds] = usePref<string[]>('outline.nowhereKinds', NONE);
  const strays = useMemo(() => nowhere.filter((e) => e.status !== 'cut' && inBranch(e, branch, index)), [nowhere, branch, index]);
  /** Kinds there is nothing of any more do not keep the rest hidden. */
  const kinds = useMemo(() => asStrings(savedKinds).filter((k) => strays.some((e) => e.type === k)), [savedKinds, strays]);
  const shownStrays = useMemo(() => strays.filter((e) => (!kinds.length || kinds.includes(e.type)) && keeps(e)), [strays, kinds, keeps]);

  // ── The tab on show ──
  const [savedTab, setTab] = usePref<string>('outline.tab', ALL);
  const tabs = useMemo<ActTab[]>(() => [
    { value: ALL, label: 'All' },
    ...full.flatMap((s) => (s.act ? [{ id: s.act.id, label: asString(s.act.name) || s.act.id, count: flatten(s.beats).length, minutes: sumMinutes(s.beats) }] : [])).map(({ id, ...t }, i) => ({ ...t, value: tabOfAct(id), number: i + 1 })),
    { value: NOWHERE, label: 'Unassigned', count: strays.length },
  ], [full, strays]);
  const tab = tabs.some((t) => t.value === savedTab) ? savedTab : ALL;
  const onlyAct = actOfTab(tab);
  const inTab = (s: OutlineSection): boolean => tab === ALL || (onlyAct !== undefined && s.act?.id === onlyAct);
  const shownSections = sections.filter(inTab);
  /** The entries of the tab before and after filtering. */
  const tally = useMemo(() => {
    if (tab === NOWHERE) return { all: strays.length, found: shownStrays.length };
    const beats = onlyAct === undefined ? all : flatten(full.find((s) => s.act?.id === onlyAct)?.beats ?? []);
    const size = (lists: ReadonlyMap<string, Entity[]>) => [...lists].reduce((n, [act, list]) => (onlyAct === undefined || act === onlyAct ? n + list.length : n), 0);
    return { all: beats.length + size(others), found: beats.filter((n) => matches?.has(n.beat.id)).length + size(also) };
  }, [tab, onlyAct, all, full, strays, shownStrays, others, also, matches]);

  const used = (key: 'characters' | 'locations') => {
    const ids = [...new Set(all.flatMap((n) => asStrings(n.beat[key])))];
    return ids.map((id) => ({ value: id, label: index.byId.get(id)?.name ?? id, hue: COLLECTION_BY_KEY[key].hue })).sort((a, b) => a.label.localeCompare(b.label));
  };

  // ── The act or beat in focus ──
  const focus = useViewFocus();
  const story = useStoryFocus();
  const target = useFocusTarget();
  const focusedAct = useFocusedAct();
  const flipped = useMemo(() => (focusedAct && savedFolds?.act === focusedAct ? asStrings(savedFolds.flipped) : NONE), [focusedAct, savedFolds]);
  // Picking the same act again later starts afresh.
  useEffect(() => { if (!focusedAct && savedFolds?.act) setFolds(NO_FOLDS); }, [focusedAct, savedFolds, setFolds]);
  /** With an act in focus the others are folded to their heading until she opens them. '' = the beats in no act. */
  const isClosed = (act: string): boolean => (focusedAct ? (act !== focusedAct) !== flipped.includes(act) : closedActs.includes(act));

  // Everything the callbacks below need, always current, so the callbacks themselves never change.
  const latest = useRef({ index, saved, moves, also, strays, full, tab, branch, openIds, foldedIds, closedActs, focusedAct, flipped, isClosed });
  latest.current = { index, saved, moves, also, strays, full, tab, branch, openIds, foldedIds, closedActs, focusedAct, flipped, isClosed };

  const foldActs = useCallback((acts: string[], close: boolean) => {
    const now = latest.current;
    const change = acts.filter((a) => now.isClosed(a) !== close);
    if (!change.length) return;
    const flip = (list: string[]) => [...list.filter((x) => !change.includes(x)), ...change.filter((x) => !list.includes(x))];
    if (now.focusedAct) setFolds({ act: now.focusedAct, flipped: flip(now.flipped) });
    else setClosedActs(flip(now.closedActs));
  }, [setClosedActs, setFolds]);

  /** Changes to a tab where the beats of this act can be seen, if the one on show leaves them out. null = the beats in no act. */
  const follow = useCallback((act: string | null) => {
    const { tab: now } = latest.current;
    const wanted = act ? tabOfAct(act) : ALL;
    if (now !== ALL && now !== wanted) setTab(wanted);
  }, [setTab]);
  const { sel, query: asked } = useRoute();
  // A beat that is opened, here or by an address that names it.
  useEffect(() => {
    const { full: secs } = latest.current;
    const found = sel ? locate(secs, sel) : undefined;
    if (found) follow(secs[found.section].act?.id ?? null);
  }, [sel, follow]);

  // ── Moving ──
  const reveal = useCallback((spot: Spot) => {
    const { foldedIds: folded } = latest.current;
    if (spot.parent && folded.includes(spot.parent)) setFoldedIds(folded.filter((x) => x !== spot.parent));
    foldActs([spot.act ?? ''], false);
  }, [foldActs, setFoldedIds]);

  const nameOf = useCallback((id: string) => asString(latest.current.index.byId.get(id)?.name) || id, []);

  const placeOf = useCallback((item: Dragged, drop: Drop): string => {
    const { index: ix, branch: told } = latest.current;
    if (drop.kind === 'beat') {
      const { act, parent } = drop.spot;
      return parent ? `Inside ${nameOf(parent)}` : act ? nameOf(act) : 'Not in an act';
    }
    if (drop.kind === 'attach') {
      const type = ix.byId.get(item.id)?.type;
      const way = type && attachmentOf(type);
      return way?.on === 'entry' ? `${way.field.label}: ${nameOf(drop.beat)}` : `On ${nameOf(drop.beat)}, under ${way?.field.label ?? ''}`;
    }
    if (drop.to.act) return nameOf(drop.to.act);
    // What a beat involves is not listed under "Not in any act", so say where it can still be found.
    const beats = beatsInvolving(item.id, ix, told);
    return beats.length ? `Unassigned, still on ${nameOf(beats[0])}` : 'Unassigned';
  }, [nameOf]);

  const onDrop = useCallback((item: Dragged, drop: Drop) => {
    if (drop.kind === 'beat') reveal(drop.spot);
    else if (drop.kind === 'loose' && drop.to.act) foldActs([drop.to.act], false);
    stageMove(moveOf(item, drop));
  }, [foldActs, reveal, stageMove]);

  /** The row may be rebuilt somewhere else; keep the keyboard on it. */
  const refocus = (handle: string) => window.setTimeout(() => doc.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(handle)}"]`)?.focus(), 30);

  /** One place up or down: within the list, then on to the next act, and after the last one out of every act. */
  const stepLoose = useCallback((id: string, from: string, dir: 'up' | 'down') => {
    const { also: lists, full: secs, tab: now, index: ix, branch: told } = latest.current;
    const acts = secs.flatMap((s) => (s.act ? [s.act.id] : []));
    const list = (lists.get(from) ?? NOTHING).map((e) => e.id);
    const at = list.indexOf(id);
    const next = from ? acts[acts.indexOf(from) + (dir === 'up' ? -1 : 1)] : dir === 'up' ? acts[acts.length - 1] : undefined;
    let to: string | null = from || null;
    let beside: { before?: string; after?: string } = {};
    if (from && dir === 'up' && at > 0) beside = { before: list[at - 1] };
    else if (from && dir === 'down' && at < list.length - 1) beside = { after: list[at + 1] };
    else if (next) {
      to = next;
      const first = lists.get(next)?.find((e) => e.id !== id)?.id;
      if (from && dir === 'down' && first) beside = { before: first };
    } else if (from && dir === 'down') to = null;
    else return;
    onDrop({ kind: 'loose', id, from: from || null }, { kind: 'loose', to: { act: to, ...beside } });
    if (to) follow(to);
    // An entry that is still on a beat is not listed there.
    else if (now !== ALL && !beatsInvolving(id, ix, told).length) setTab(NOWHERE);
    refocus(looseKey(to, id));
  }, [follow, onDrop, setTab]);

  // ── Applying ──
  const applyMoves = useCallback(async (): Promise<boolean> => {
    const { moves: sent } = latest.current;
    const { index: ix, slug } = useBadger.getState();
    const { patches, moves: valid } = replay(ix, sent);
    const back = inverse(patches, ix);
    setApplying(true);
    const results = await Promise.allSettled([...patches].map(([id, patch]) => patchEntity(id, patch)));
    setApplying(false);
    // The store has shown what went wrong. What did not get saved stays on the page as a move.
    if (results.some((r) => r.status === 'rejected')) { setMoves((cur) => tidy(useBadger.getState().index, cur)); return false; }
    setMoves((cur) => cur.filter((m) => !sent.includes(m)));
    if (patches.size) toast(`Applied ${plural(countChanges(valid), 'change')}`, { key: 'outline-move', action: { label: 'Undo', run: () => { if (useBadger.getState().slug === slug) quietly(apply(back)); } } });
    return true;
  }, []);
  const reset = useCallback(() => setMoves(NO_MOVES), []);

  const [leaving, setLeaving] = useState<{ answer: (leave: boolean) => void } | null>(null);
  const unsaved = changes > 0;
  useEffect(() => (unsaved ? guardLeaving(() => new Promise((resolve) => setLeaving({ answer: (leave) => { setLeaving(null); resolve(leave); } }))) : undefined), [unsaved]);
  const stagedLayer = (
    <>
      {unsaved && <StagedBar count={changes} busy={applying} onApply={() => { void applyMoves(); }} onReset={reset} />}
      {leaving && <LeaveDialog count={changes} busy={applying} onStay={() => { if (!applying) leaving.answer(false); }} onDiscard={() => { reset(); leaving.answer(true); }} onApply={() => { void applyMoves().then(leaving.answer); }} />}
    </>
  );

  const step = useCallback((id: string, dir: Step) => {
    const { full: secs } = latest.current;
    const found = locate(secs, id);
    if (!found) return;
    const { siblings, at, parent, grandparent, section } = found;
    const act = secs[section].act?.id ?? null;
    const inParent = parent?.beat.id ?? null;
    let spot: Spot | undefined;
    if (dir === 'up') {
      if (at > 0) spot = { act, parent: inParent, before: siblings[at - 1].beat.id };
      else if (!parent && section > 0) spot = { act: secs[section - 1].act?.id ?? null, parent: null };
    } else if (dir === 'down') {
      if (at < siblings.length - 1) spot = { act, parent: inParent, after: siblings[at + 1].beat.id };
      else if (!parent && section < secs.length - 1) spot = { act: secs[section + 1].act?.id ?? null, parent: null, before: secs[section + 1].beats[0]?.beat.id };
    } else if (dir === 'in') {
      if (at > 0) spot = { act, parent: siblings[at - 1].beat.id };
    } else if (parent) spot = { act, parent: grandparent?.beat.id ?? null, after: parent.beat.id };
    if (!spot) return;
    onDrop({ kind: 'beat', id }, { kind: 'beat', spot });
    follow(spot.act);
    refocus(id);
  }, [follow, onDrop]);

  const moveAct = useCallback((id: string, dir: -1 | 1) => {
    const { index: ix, full: secs } = latest.current;
    quietly(apply(planActMove(ix, secs.flatMap((s) => (s.act ? [s.act.id] : [])), id, dir)));
  }, []);

  const drag = useBeatDrag({ scroller, doc, tabs: tabRow, nameOf, placeOf, canAttach: (id, beat) => canAttach(index, id, beat), onDrop });
  const { begin: beginDrag } = drag;
  const dragging = drag.dragging && itemKey(drag.dragging);

  // ── Adding ──
  const [addingAt, setAddingAt] = useState<Spot | 'act' | null>(null);
  const draft = useRef<{ text: string; kind: BeatKind }>({ text: '', kind: 'beat' });
  const commit = useCallback(async (name: string, kind: BeatKind): Promise<boolean> => {
    // A new entry is saved at once, so its place is worked out from what is saved.
    const { saved: ix, branch: br } = latest.current;
    if (addingAt === null) return false;
    const only = br ? { branches: [br] } : {};
    try {
      if (addingAt === 'act') {
        const order = Math.max(0, ...sortedActs(ix).map((a) => asNumber(a.order) ?? 0)) + 1;
        const act = await createEntity('acts', { name, order, ...only });
        draft.current = { text: '', kind: 'beat' };
        foldActs([act.id], false);
        setAddingAt({ act: act.id, parent: null });
        return true;
      }
      const { fields, shift } = planInsert(ix, tellingRank(ix), addingAt);
      // A moment belongs to the same versions of the story as the beat it is part of.
      const inherited = addingAt.parent ? asStrings(ix.byId.get(addingAt.parent)?.branches) : NONE;
      await apply(shift);
      const beat = await createEntity('beats', { name, ...fields, ...(kind === 'gap' ? { weight: 'gap' } : {}), ...(inherited.length && !br ? { branches: inherited } : only) });
      // Its neighbours may have been moved here and not applied yet; then it goes along with them.
      if (latest.current.moves.length) stageMove({ kind: 'beat', id: beat.id, spot: addingAt });
      draft.current = { text: '', kind: 'beat' };
      setAddingAt({ act: addingAt.act, parent: addingAt.parent, after: beat.id });
      return true;
    } catch { return false; /* the store has shown the error; the text stays in the field */ }
  }, [addingAt, foldActs, stageMove]);
  const adding = useMemo<Adding>(() => ({
    at: addingAt,
    start: setAddingAt,
    cancel: (key) => setAddingAt((cur) => (addKey(cur) === key ? null : cur)),
    commit,
    draft,
  }), [addingAt, commit]);

  // ── Card and row callbacks ──
  /** Brings a beat into view. Set further down, where everything it needs is known. */
  const showBeat = useRef<(id: string) => void>(() => undefined);
  const toggleOpen = useCallback((id: string) => setOpenIds(toggled(latest.current.openIds, id)), [setOpenIds]);
  const toggleAct = useCallback((id: string) => foldActs([id], !latest.current.isClosed(id)), [foldActs]);
  const actions = useMemo<OutlineActions>(() => ({
    toggleOpen,
    toggleMoments: (id) => setFoldedIds(toggled(latest.current.foldedIds, id)),
    step,
    beginDrag: (id, e) => beginDrag({ kind: 'beat', id }, e),
    beginLooseDrag: (id, act, e) => beginDrag({ kind: 'loose', id, from: act || null }, e),
    stepLoose,
    placeLoose: (id, from, to) => onDrop({ kind: 'loose', id, from: from || null }, { kind: 'loose', to: { act: to || null } }),
    unattach: (id, beat) => setMoves((cur) => cur.filter((m) => m.kind !== 'attach' || m.id !== id || m.beat !== beat)),
    acts: () => latest.current.full.flatMap((s) => (s.act ? [{ id: s.act.id, name: asString(s.act.name) || s.act.id }] : [])),
    beatsFor: (act, id) => {
      const { full: secs, index: ix } = latest.current;
      return flatten(secs.find((s) => s.act?.id === act)?.beats ?? []).filter((n) => canAttach(ix, id, n.beat.id)).map((n) => ({ id: n.beat.id, name: asString(n.beat.name) || n.beat.id }));
    },
    attach: (id, from, beat) => onDrop({ kind: 'loose', id, from: from || null }, { kind: 'attach', beat }),
    addMoment: (id) => {
      const { full: secs } = latest.current;
      const found = locate(secs, id);
      const spot: Spot = { act: found ? secs[found.section].act?.id ?? null : null, parent: id };
      reveal(spot);
      setAddingAt(spot);
    },
    addBeside: (id, side) => {
      const { full: secs } = latest.current;
      const found = locate(secs, id);
      if (!found) return;
      const { siblings, at, parent, section } = found;
      const here = { act: secs[section].act?.id ?? null, parent: parent?.beat.id ?? null };
      // The place before a beat is the one after the beat in front of it, as the flow names it.
      setAddingAt(side === 'after' ? { ...here, after: id } : at === 0 ? { ...here, before: id } : { ...here, after: siblings[at - 1].beat.id });
    },
    show: (id) => showBeat.current(id),
  }), [beginDrag, onDrop, reveal, setFoldedIds, step, stepLoose, toggleOpen]);

  const chooseTab = (next: string) => {
    if (next === tab) return;
    setTab(next);
    if (!draft.current.text.trim()) setAddingAt(null);
    // Start at the top of what the tab shows, not part of the way down.
    const view = scroller.current;
    if (view && doc.current) view.scrollTop = Math.min(view.scrollTop, view.scrollTop + doc.current.getBoundingClientRect().top - view.getBoundingClientRect().top);
  };

  const clearFilters = () => { setSearch(''); setFilters(NO_FILTERS); };

  const goTo = (id: string) => {
    const found = locate(full, id);
    // A beat that is not on the page (cut and hidden, or in another version of the story) is shown on its own page.
    if (!found) { showEntry(id); return; }
    const act = full[found.section].act?.id ?? null;
    // Its act is unfolded, and so is every beat it is a moment of.
    const above: string[] = [];
    for (let up = found.parent; up; up = locate(full, up.beat.id)?.parent ?? null) above.push(up.beat.id);
    if (foldedIds.some((x) => above.includes(x))) setFoldedIds(foldedIds.filter((x) => !above.includes(x)));
    reveal({ act, parent: null });
    follow(act);
    if (matches && !matches.has(id)) clearFilters();
    setSpotted(id);
    window.clearTimeout(spotTimer.current);
    spotTimer.current = window.setTimeout(() => setSpotted(null), 1600);
    // After the act has been unfolded, the tab changed or the filters cleared.
    window.setTimeout(() => doc.current?.querySelector(`[data-beat="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
  };
  showBeat.current = goTo;

  // Both leave alone what is on the other tabs.
  const here = full.filter(inTab);
  const beatsHere = here.flatMap((s) => flatten(s.beats));
  /** What has its details open in place: the acts and what is in them without a beat. */
  const opensHere = () => (tab === NOWHERE ? shownStrays.map((e) => e.id)
    : here.flatMap((s) => (s.act ? [s.act.id, ...(others.get(s.act.id) ?? NOTHING).map((e) => e.id)] : [])));
  const except = (list: string[], ids: string[]): string[] => (tab === ALL ? [] : list.filter((x) => !ids.includes(x)));
  const everyAct = () => full.map((s) => s.act?.id ?? '');
  /** Shows every beat and moment. Details stay closed: they are opened on the act or entry they belong to. */
  const expandAll = () => {
    // Nothing is folded among the unassigned entries, so there it is the entries that open.
    if (tab === NOWHERE) { const ids = opensHere(); setOpenIds([...except(openIds, ids), ...ids]); return; }
    setFoldedIds(except(foldedIds, beatsHere.map((n) => n.beat.id)));
    if (tab === ALL) foldActs(everyAct(), false);
  };
  /** On the All tab every act goes down to its heading. An act on its own tab keeps its beats and folds their moments. */
  const collapseAll = () => {
    setOpenIds(except(openIds, opensHere()));
    setFoldedIds([...except(foldedIds, beatsHere.map((n) => n.beat.id)), ...beatsHere.filter((n) => n.children.length).map((n) => n.beat.id)]);
    if (tab === ALL) foldActs(everyAct(), true);
  };

  /** When the beat named in the address was gone to. */
  const arrivedAt = useRef(-Infinity);
  // Open what is in focus and go to it, when it is picked and when the page opens.
  const focusKind = story.active ? target?.kind : undefined;
  const focusId = story.active ? target?.id ?? '' : '';
  useEffect(() => {
    if (!focusKind || !focusId) return;
    const { full: secs, foldedIds: folds } = latest.current;
    if (focusKind === 'beat') {
      const found = locate(secs, focusId);
      if (!found) return;
      foldActs([secs[found.section].act?.id ?? ''], false);
      // The beat with its moments, and every beat it is inside of.
      const chain: string[] = [];
      for (let id: string | undefined = focusId; id; id = locate(secs, id)?.parent?.beat.id) chain.push(id);
      if (folds.some((x) => chain.includes(x))) setFoldedIds(folds.filter((x) => !chain.includes(x)));
    }
    // After the acts have been folded and unfolded.
    const timer = window.setTimeout(() => {
      // The page was opened for one beat, and is on its way there.
      if (performance.now() - arrivedAt.current < 1000) return;
      const at = CSS.escape(focusId);
      const el = doc.current?.querySelector(focusKind === 'act' ? `.ol-act-head[data-act="${at}"]` : `[data-beat="${at}"]`);
      const view = scroller.current?.getBoundingClientRect();
      const box = el?.getBoundingClientRect();
      if (!el || !view || !box) return;
      // An act needs room below its heading; a beat only has to be on the page.
      const low = focusKind === 'act' ? view.top + view.height / 2 : view.bottom;
      if (box.top >= view.top && (focusKind === 'act' ? box.top : box.bottom) <= low) return;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: focusKind === 'act' ? 'start' : 'center', behavior: calm ? 'auto' : 'smooth' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [focusKind, focusId, reading, foldActs, setFoldedIds]);

  // A beat named in the address, as "Show on Flow" on the Beats page does: go to it once, and again when another is named.
  const wanted = asked.beat ?? '';
  const arrived = useRef('');
  useEffect(() => {
    if (!wanted) { arrived.current = ''; return; }
    // Not loaded yet, or not in this version of the story.
    if (arrived.current === wanted || !locate(withCut, wanted)) return;
    // A cut beat is on the page only while the cut ones are shown.
    if (!locate(full, wanted)) { setShowCut(true); return; }
    arrived.current = wanted;
    arrivedAt.current = performance.now();
    if (reading) setReading(false);
    showBeat.current(wanted);
  }, [wanted, full, withCut, reading, setReading, setShowCut]);

  const open = useMemo(() => new Set(openIds), [openIds]);
  const folded = useMemo(() => new Set(matches ? [] : foldedIds), [foldedIds, matches]);
  const look: Look = { folded, matches, focus, story, detailed: density === 'summaries', dots: !branch, movable: !filtering, spotted, dragging, marks, adding, actions };
  const looseLook: LooseLook = { open, focus, detailed: look.detailed, dots: look.dots, movable: look.movable, dragging, marks, actions };
  const trayLook: LooseLook = { ...looseLook, tile: true };
  const kindFilter = <FilterMenu label="Kind" value={kinds} onChange={setKinds} options={STORY_KINDS.filter((k) => strays.some((e) => e.type === k)).map((k) => ({ value: k, label: COLLECTION_BY_KEY[k].plural, hue: COLLECTION_BY_KEY[k].hue }))} />;
  /** On an act's own tab its tray also holds what is in no act, so it can be pulled in from there. */
  const traysStrays = onlyAct !== undefined && (shownStrays.length > 0 || (strays.length > 0 && !filtering));
  /** The page is laid out in two sides when any act on show has something that is not on a beat. */
  const hasTray = tab !== NOWHERE && (traysStrays || shownSections.some((s) => !!s.act && (also.get(s.act.id)?.length ?? 0) > 0));

  const empty = full.length === 0;
  if (reading && live.length > 0) {
    return (
      <div className="view ol-view">
        <ViewHeader title="Flow" icon="Route" hue="lavender" actions={<Button icon="ArrowLeft" onClick={() => setReading(false)}>Back to the flow</Button>} />
        <div className={cx('view-body', unsaved && 'is-staged')}><ReadingView sections={live} /></div>
        {stagedLayer}
      </div>
    );
  }

  const acts = full.filter((s) => s.act);
  /** The chart follows the tab: one act on its own tab, and nothing where there are no beats. */
  const pacing = live.filter(inTab);
  const renderSection = (s: OutlineSection) => {
    const act = s.act?.id ?? null;
    // An act on its own tab is always open.
    const closed = !matches && onlyAct === undefined && isClosed(act ?? '');
    const i = sections.indexOf(s);
    const first = s.beats[0]?.beat.id ?? '';
    // Counts and times describe the whole act, not just what the filters leave.
    const whole = full.find((x) => (x.act?.id ?? null) === act) ?? s;
    const at = acts.findIndex((x) => x.act?.id === act);
    const extra = act ? also.get(act) ?? NOTHING : NOTHING;
    return (
      <section key={act ?? '-'} className={cx('ol-act', !act && 'is-loose')}>
        {/* The lines join the beats, which are in order. What is in the act without a beat stands beside them, off the lines. */}
        <div className="ol-track">
        {act
          ? <ActHead id={act} number={at + 1} count={flatten(whole.beats).length} others={others.get(act)?.length ?? 0} minutes={sumMinutes(whole.beats)} foldable={onlyAct === undefined} held={!!matches} closed={closed} open={open.has(act)} first={first} beats={closed ? '' : flatten(s.beats).map((n) => n.beat.id).join(' ')} detailed={look.detailed} dots={look.dots} faded={focus.level(act) === 'out'}
              canUp={at > 0} canDown={at < acts.length - 1} onOpen={toggleOpen} onFold={toggleAct} onMove={moveAct} />
          : <header className="ol-act-head" data-drop="head" data-act="" data-first={closed ? '' : first}>
              <span className="ol-act-number" aria-hidden />
              {/* Folded like an act, so that "Collapse all" leaves nothing but headings. */}
              <button type="button" className="ol-fold" disabled={!!matches} aria-expanded={!closed} aria-label={`${closed ? 'Show' : 'Hide'} the beats not in an act`} onClick={() => toggleAct('')}><Icon name="ChevronRight" size="sm" /></button>
              <h2 className={cx('head grow', focus.active && flatten(whole.beats).every((n) => focus.level(n.beat.id) === 'out') && 'is-unfocused')}>Not in an act</h2>
              <span className="meta">{plural(flatten(whole.beats).length, 'beat')}</span>
            </header>}
        {!closed && <BeatFlow nodes={s.beats} act={act} look={look} firstSection={i === 0} lastSection={i === sections.length - 1} addable={!filtering} />}
        </div>
        {!closed && act && hasTray && (
          <aside className={cx('ol-tray', !extra.length && !traysStrays && 'is-empty')} aria-label={`Not on a beat in ${nameOf(act)}`}>
            <div className="ol-tray-zone" data-drop="tray" data-act={act}>
              <header className="ol-tray-head"><h3 className="title">In this act, not on a beat</h3>{extra.length > 0 && <Badge>{extra.length}</Badge>}</header>
              {extra.length > 0
                ? <LooseList entries={extra} act={act} look={trayLook} />
                : <p className="meta ol-tray-none">Nothing in this act is waiting for a beat.</p>}
            </div>
            {traysStrays && <Nowhere entries={shownStrays} total={strays.length} alone={false} look={trayLook} filter={kindFilter} tray />}
          </aside>
        )}
      </section>
    );
  };

  return (
    <div className="view ol-view">
      <ViewHeader title="Flow" icon="Route" hue="lavender" actions={live.length > 0 && <Button icon="BookOpen" onClick={() => setReading(true)}>Read</Button>}>
        {(!empty || cutCount > 0) && (
          <Toolbar>
            <SearchInput value={search} onChange={setSearch} placeholder="Search the story" />
            <FilterMenu label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={MATURITY.filter((m) => showCut || m.value !== 'cut')} />
            <FilterMenu label="Weight" value={filters.weight} onChange={(weight) => setFilters({ ...filters, weight })} options={WEIGHTS} />
            <FilterMenu label="Characters" value={filters.characters} onChange={(characters) => setFilters({ ...filters, characters })} options={used('characters')} />
            <FilterMenu label="Locations" value={filters.locations} onChange={(locations) => setFilters({ ...filters, locations })} options={used('locations')} />
            {filtering && <><Button variant="ghost" size="sm" icon="X" onClick={clearFilters}>Clear</Button><span className="meta">{tally.found} of {tally.all}</span></>}
            <span className="spacer" />
            {(cutCount > 0 || showCut) && <Button variant="ghost" size="sm" icon={showCut ? 'EyeOff' : 'Eye'} aria-pressed={showCut} onClick={() => setShowCut(!showCut)}>{showCut ? 'Hide cut' : `Show ${cutCount} cut`}</Button>}
            <Button variant="ghost" size="sm" onClick={expandAll}>Expand all</Button>
            <Button variant="ghost" size="sm" onClick={collapseAll}>Collapse all</Button>
            <SegmentedControl label="Detail" value={density} onChange={setDensity} options={[{ value: 'titles', label: 'Titles' }, { value: 'summaries', label: 'Summaries' }]} />
          </Toolbar>
        )}
        <ActTabs tabs={tabs} value={tab} over={drag.tab} dragging={dragging !== null} row={tabRow} onChange={chooseTab} />
      </ViewHeader>
      <div className={cx('view-body', unsaved && 'is-staged', hasTray && 'has-tray')} ref={scroller}>
        {pacing.some((s) => s.beats.length > 0) && <Pacing sections={pacing} numberOf={(id) => tabs.find((t) => t.value === tabOfAct(id))?.number} onGo={goTo} />}
        <div className={cx('ol-doc', hasTray && 'has-tray', drag.dragging?.kind === 'loose' && 'is-placing')} ref={doc}>
          {empty && tab === ALL && addingAt === null && (
            <EmptyState icon="ListTree" hue="slate" title="No acts or beats yet"
              actions={<><Button variant="primary" icon="Plus" onClick={() => setAddingAt('act')}>Add an act</Button><Button icon="Plus" onClick={() => setAddingAt({ act: null, parent: null })}>Add a beat</Button></>} />
          )}
          {empty && tab === ALL && addingAt !== null && addingAt !== 'act' && <BeatFlow nodes={NO_BEATS} act={null} look={look} firstSection lastSection addable />}
          {(tab === NOWHERE ? filtering && shownStrays.length === 0 : !empty && shownSections.length === 0) && (
            <EmptyState icon="Search" title={tab === ALL ? 'No beats match' : 'Nothing matches'} actions={<Button onClick={clearFilters}>Clear search and filters</Button>} />
          )}
          {shownSections.map(renderSection)}
          {!filtering && tab === ALL && (addingAt === 'act'
            ? <AddLine key="act" adding={adding} act />
            : !empty && <Button icon="Plus" className="ol-add-act" onClick={() => setAddingAt('act')}>Add act</Button>)}
          {tab === ALL && <DeletedLine types={TYPES} />}
          {(tab === NOWHERE ? !filtering || shownStrays.length > 0 : tab === ALL && (shownStrays.length > 0 || (strays.length > 0 && !filtering) || drag.dragging?.kind === 'loose')) && (
            <Nowhere entries={shownStrays} total={strays.length} alone={tab === NOWHERE} look={looseLook}
              filter={kindFilter} />
          )}
          {drag.layer}
        </div>
      </div>
      {stagedLayer}
    </div>
  );
}
