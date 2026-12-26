// The story top to bottom: acts and beats down one spine, readable, editable and reorderable in place.

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, MATURITY } from '../../../shared/schema.ts';
import { EntitySheet, FieldEditor, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash } from '../../entity/index.ts';
import { useFocusTarget, useStoryFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity, useIsSelected } from '../../lib/router.ts';
import { createEntity, patchEntity, useEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asNumber, asString, asStrings, cx, matchScore, plural } from '../../lib/util.ts';
import { FocusButton, useFocusedAct } from '../../story/focusActions.tsx';
import { Badge, Button, Chip, EmptyState, Icon, IconButton, Menu, SearchInput, SegmentedControl, toast, Toolbar, ViewHeader } from '../../ui/index.ts';
import { addKey, AddLine, InsertPoint } from './AddLine.tsx';
import type { Adding } from './AddLine.tsx';
import { BeatRow, BranchDots } from './BeatRow.tsx';
import type { OutlineActions, Step } from './BeatRow.tsx';
import {
  buildOutline, flatten, formatMinutes, inverse, locate, planActMove, planInsert, planMove, pruneSections, sortedActs, spotKey, sumMinutes, tellingRank,
} from './model.ts';
import type { BeatKind, BeatNode, OutlineSection, Patches, Spot } from './model.ts';
import { Pacing } from './Pacing.tsx';
import { ReadingView } from './ReadingView.tsx';
import { useBeatDrag } from './useBeatDrag.tsx';
import './OutlineView.css';

const NONE: string[] = [];
const ACTS = COLLECTION_BY_KEY.acts;
const QUESTION = ACTS.fields.find((f) => f.key === 'question');
/** What the head of an act says itself, or says by where it stands. */
const ON_ACT = ['name', 'status', 'summary', 'question', 'order', 'story'];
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

/** What the recursive lists need to know. Rows only receive the primitives they use. */
interface Look {
  open: Set<string>;
  folded: Set<string>;
  matches: Set<string> | null;
  focus: StoryFocus;
  detailed: boolean;
  dots: boolean;
  movable: boolean;
  spotted: string | null;
  dragging: string | null;
  adding: Adding;
  actions: OutlineActions;
}

function BeatList({ nodes, act, parent, look, firstSection, lastSection }: { nodes: BeatNode[]; act: string | null; parent: string | null; look: Look; firstSection: boolean; lastSection: boolean }) {
  const last = nodes[nodes.length - 1];
  const tail: Spot | null = last ? { act, parent, after: last.beat.id } : null;
  return (
    <ol className={cx('ol-list', parent && 'is-nested')}>
      {nodes.map((n, i) => {
        const { id } = n.beat;
        const folded = look.folded.has(id);
        const inside: Spot = { act, parent: id };
        const starting = addKey(look.adding.at) === spotKey(inside);
        const showMoments = n.children.length > 0 && !folded;
        const before: Spot = i === 0 ? { act, parent, before: id } : { act, parent, after: nodes[i - 1].beat.id };
        return (
          <li key={id} data-item={id} className={cx('ol-item', look.dragging === id && 'is-dragging')}>
            <InsertPoint spot={before} adding={look.adding} enabled={look.movable} />
            <BeatRow
              id={id} act={act ?? ''} parent={parent ?? ''} first={showMoments ? n.children[0].beat.id : ''} moments={n.children.length} folded={folded}
              open={look.open.has(id)} detailed={look.detailed} dim={!!look.matches && !look.matches.has(id)} faded={look.focus.level(id) === 'out'} spotted={look.spotted === id} movable={look.movable}
              canUp={i > 0 || (!parent && !firstSection)} canDown={i < nodes.length - 1 || (!parent && !lastSection)} canIn={i > 0} dots={look.dots} actions={look.actions}
            />
            {showMoments && <BeatList nodes={n.children} act={act} parent={id} look={look} firstSection={firstSection} lastSection={lastSection} />}
            {starting && <div className="ol-list is-nested"><AddLine key={spotKey(inside)} adding={look.adding} /></div>}
          </li>
        );
      })}
      {/* An act ends with its own "Add beat" button, so the last seam only appears there while it is in use. */}
      {tail && (parent !== null || addKey(look.adding.at) === spotKey(tail)) && <li><InsertPoint spot={tail} adding={look.adding} enabled={look.movable} /></li>}
    </ol>
  );
}

interface ActHeadProps {
  id: string; number: number; count: number; minutes: number | undefined; closed: boolean; open: boolean; first: string; detailed: boolean; dots: boolean; faded: boolean;
  canUp: boolean; canDown: boolean; onOpen: (id: string) => void; onFold: (id: string) => void; onMove: (id: string, dir: -1 | 1) => void;
}

const ActHead = memo(function ActHead({ id, number, count, minutes, closed, open, first, detailed, dots, faded, canUp, canDown, onOpen, onFold, onMove }: ActHeadProps) {
  const act = useEntity(id);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  if (!act) return null;
  const away = faded && !selected;
  return (
    <header className={cx('ol-act-head', away && 'is-away', flash && 'flash', selected && 'is-selected', act.status === 'cut' && 'is-cut')} data-drop="head" data-act={id} data-first={closed ? '' : first}>
      <span className="ol-act-number strong" aria-hidden>{number}</span>
      <div className={cx('grow', away && 'is-unfocused')}>
        <div className="ol-head">
          <div className="ol-name"><MarkdownEditor singleLine value={act.name} className="head ent-name" label="Act name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
          <ReviewDot id={id} />
          {dots && <BranchDots ids={act.branches} />}
          <button type="button" className="ol-moments" aria-expanded={!closed} aria-label={`${closed ? 'Show' : 'Hide'} the beats of ${act.name}`} onClick={() => onFold(id)}>
            <Icon name="ChevronRight" size="sm" />{plural(count, 'beat')}{minutes !== undefined && ` · ${formatMinutes(minutes)}`}
          </button>
          {act.status !== 'cut' && <FocusButton kind="act" id={id} />}
          <Menu label="Act" placement="bottom-end"
            items={[
              { label: 'Move act up', icon: 'ArrowUp', disabled: !canUp, onSelect: () => onMove(id, -1) },
              { label: 'Move act down', icon: 'ArrowDown', disabled: !canDown, onSelect: () => onMove(id, 1) },
              'divider',
              { label: 'Open in panel', icon: 'PanelRight', onSelect: () => openEntity(id) },
            ]}
            trigger={(p) => <IconButton icon="Ellipsis" size="sm" label="More" {...p} />} />
          <StatusSelect status={act.status} onChange={(status) => quietly(patchEntity(id, { status }))} />
          <IconButton icon={open ? 'ChevronUp' : 'ChevronDown'} size="sm" label={open ? 'Show less' : 'Show more'} aria-expanded={open} onClick={() => onOpen(id)} />
        </div>
        {QUESTION && <FieldEditor def={QUESTION} value={act.question} placeholder={QUESTION.label} onChange={(v) => patchEntity(id, { question: v ?? null })} />}
        {(detailed || open) && <MarkdownEditor value={act.summary} className="muted" label="Summary" placeholder="Summary" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />}
        <Slide open={open}><div className="ol-sheet"><EntitySheet id={id} omit={ON_ACT} dense /></div></Slide>
      </div>
    </header>
  );
});

export default function OutlineView() {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);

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

  // ── The outline ──
  const rank = useMemo(() => tellingRank(index), [index]);
  const live = useMemo(() => buildOutline(index, branch, false, rank), [index, branch, rank]);
  const withCut = useMemo(() => buildOutline(index, branch, true, rank), [index, branch, rank]);
  const full = showCut ? withCut : live;
  const all = useMemo(() => full.flatMap((s) => flatten(s.beats)), [full]);
  const cutCount = useMemo(() => withCut.flatMap((s) => flatten(s.beats)).filter((n) => n.beat.status === 'cut').length, [withCut]);

  const filtering = !!query || Object.values(filters).some((v) => v.length > 0);
  const matches = useMemo(() => {
    if (!filtering) return null;
    const any = (want: string[], have: string[]) => !want.length || want.some((w) => have.includes(w));
    const needle = query.toLowerCase();
    return new Set(all.map((n) => n.beat).filter((b) => any(filters.status, [asString(b.status) || 'seed']) && any(filters.weight, [asString(b.weight)])
      && any(filters.characters, asStrings(b.characters)) && any(filters.locations, asStrings(b.locations))
      && (!needle || matchScore(query, b.name) >= 25 || [b.summary, b.body].some((t) => asString(t).toLowerCase().includes(needle)))).map((b) => b.id));
  }, [all, filtering, filters, query]);
  const sections = useMemo(() => (matches ? pruneSections(full, (b) => matches.has(b.id)) : full), [full, matches]);

  const used = (key: 'characters' | 'locations') => {
    const ids = [...new Set(all.flatMap((n) => asStrings(n.beat[key])))];
    return ids.map((id) => ({ value: id, label: index.byId.get(id)?.name ?? id, hue: COLLECTION_BY_KEY[key].hue })).sort((a, b) => a.label.localeCompare(b.label));
  };

  // ── The act or beat in focus ──
  const focus = useStoryFocus();
  const target = useFocusTarget();
  const focusedAct = useFocusedAct();
  const flipped = useMemo(() => (focusedAct && savedFolds?.act === focusedAct ? asStrings(savedFolds.flipped) : NONE), [focusedAct, savedFolds]);
  // Picking the same act again later starts afresh.
  useEffect(() => { if (!focusedAct && savedFolds?.act) setFolds(NO_FOLDS); }, [focusedAct, savedFolds, setFolds]);
  /** With an act in focus the others are folded to their heading until she opens them. '' = the beats in no act. */
  const isClosed = (act: string): boolean => (focusedAct ? (act !== focusedAct) !== flipped.includes(act) : closedActs.includes(act));

  // Everything the callbacks below need, always current, so the callbacks themselves never change.
  const latest = useRef({ index, rank, full, branch, openIds, foldedIds, closedActs, focusedAct, flipped, isClosed });
  latest.current = { index, rank, full, branch, openIds, foldedIds, closedActs, focusedAct, flipped, isClosed };

  const foldActs = useCallback((acts: string[], close: boolean) => {
    const now = latest.current;
    const change = acts.filter((a) => now.isClosed(a) !== close);
    if (!change.length) return;
    const flip = (list: string[]) => [...list.filter((x) => !change.includes(x)), ...change.filter((x) => !list.includes(x))];
    if (now.focusedAct) setFolds({ act: now.focusedAct, flipped: flip(now.flipped) });
    else setClosedActs(flip(now.closedActs));
  }, [setClosedActs, setFolds]);

  // ── Moving ──
  const reveal = useCallback((spot: Spot) => {
    const { foldedIds: folded } = latest.current;
    if (spot.parent && folded.includes(spot.parent)) setFoldedIds(folded.filter((x) => x !== spot.parent));
    foldActs([spot.act ?? ''], false);
  }, [foldActs, setFoldedIds]);

  const placeOf = useCallback((spot: Spot): string => {
    const { index: ix } = latest.current;
    if (spot.parent) return `Inside ${ix.byId.get(spot.parent)?.name ?? spot.parent}`;
    return spot.act ? ix.byId.get(spot.act)?.name ?? spot.act : 'Not in an act';
  }, []);

  const move = useCallback((id: string, spot: Spot) => {
    const { index: ix, rank: rk } = latest.current;
    const patches = planMove(ix, rk, id, spot);
    if (!patches.size) return;
    const back = inverse(patches, ix);
    const own = patches.get(id);
    reveal(spot);
    quietly(apply(patches));
    if (own && ('act' in own || 'parent' in own)) {
      toast(`Moved "${ix.byId.get(id)?.name ?? id}"`, { detail: placeOf(spot), key: 'outline-move', action: { label: 'Undo', run: () => quietly(apply(back)) } });
    }
  }, [placeOf, reveal]);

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
    move(id, spot);
    // The row may have been rebuilt somewhere else; keep the keyboard on it.
    window.setTimeout(() => doc.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(id)}"]`)?.focus(), 30);
  }, [move]);

  const moveAct = useCallback((id: string, dir: -1 | 1) => {
    const { index: ix, full: secs } = latest.current;
    quietly(apply(planActMove(ix, secs.flatMap((s) => (s.act ? [s.act.id] : [])), id, dir)));
  }, []);

  const nameOf = useCallback((id: string) => latest.current.index.byId.get(id)?.name ?? id, []);
  const drag = useBeatDrag({ scroller, doc, nameOf, placeOf, onDrop: move });
  const { begin: beginDrag } = drag;

  // ── Adding ──
  const [addingAt, setAddingAt] = useState<Spot | 'act' | null>(null);
  const draft = useRef<{ text: string; kind: BeatKind }>({ text: '', kind: 'beat' });
  const commit = useCallback(async (name: string, kind: BeatKind): Promise<boolean> => {
    const { index: ix, rank: rk, branch: br } = latest.current;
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
      const { fields, shift } = planInsert(ix, rk, addingAt);
      // A moment belongs to the same versions of the story as the beat it is part of.
      const inherited = addingAt.parent ? asStrings(ix.byId.get(addingAt.parent)?.branches) : NONE;
      await apply(shift);
      const beat = await createEntity('beats', { name, ...fields, ...(kind === 'gap' ? { weight: 'gap' } : {}), ...(inherited.length && !br ? { branches: inherited } : only) });
      draft.current = { text: '', kind: 'beat' };
      setAddingAt({ act: addingAt.act, parent: addingAt.parent, after: beat.id });
      return true;
    } catch { return false; /* the store has shown the error; the text stays in the field */ }
  }, [addingAt, foldActs]);
  const adding = useMemo<Adding>(() => ({
    at: addingAt,
    start: setAddingAt,
    cancel: (key) => setAddingAt((cur) => (addKey(cur) === key ? null : cur)),
    commit,
    draft,
  }), [addingAt, commit]);

  // ── Row callbacks ──
  const toggleOpen = useCallback((id: string) => setOpenIds(toggled(latest.current.openIds, id)), [setOpenIds]);
  const toggleAct = useCallback((id: string) => foldActs([id], !latest.current.isClosed(id)), [foldActs]);
  const actions = useMemo<OutlineActions>(() => ({
    toggleOpen,
    toggleMoments: (id) => setFoldedIds(toggled(latest.current.foldedIds, id)),
    step,
    beginDrag,
    addMoment: (id) => {
      const { full: secs } = latest.current;
      const found = locate(secs, id);
      const spot: Spot = { act: found ? secs[found.section].act?.id ?? null : null, parent: id };
      reveal(spot);
      setAddingAt(spot);
    },
  }), [beginDrag, reveal, setFoldedIds, step, toggleOpen]);

  const clearFilters = () => { setSearch(''); setFilters(NO_FILTERS); };

  const goTo = (id: string) => {
    const found = locate(full, id);
    if (found) reveal({ act: full[found.section].act?.id ?? null, parent: null });
    if (matches && !matches.has(id)) clearFilters();
    setSpotted(id);
    window.clearTimeout(spotTimer.current);
    spotTimer.current = window.setTimeout(() => setSpotted(null), 1600);
    // After the act has been unfolded or the filters cleared.
    window.setTimeout(() => doc.current?.querySelector(`[data-beat="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);
  };

  const expandAll = () => { setOpenIds([...full.flatMap((s) => (s.act ? [s.act.id] : [])), ...all.map((n) => n.beat.id)]); setFoldedIds([]); foldActs(full.map((s) => s.act?.id ?? ''), false); };
  const collapseAll = () => { setOpenIds([]); setFoldedIds(all.filter((n) => n.children.length).map((n) => n.beat.id)); };

  // Open what is in focus and go to it, when it is picked and when the page opens.
  const focusKind = focus.active ? target?.kind : undefined;
  const focusId = focus.active ? target?.id ?? '' : '';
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

  const open = useMemo(() => new Set(openIds), [openIds]);
  const folded = useMemo(() => new Set(matches ? [] : foldedIds), [foldedIds, matches]);
  const look: Look = { open, folded, matches, focus, detailed: density === 'summaries', dots: !branch, movable: !filtering, spotted, dragging: drag.dragging, adding, actions };

  const empty = full.length === 0;
  if (reading && live.length > 0) {
    return (
      <div className="view">
        <ViewHeader title="Outline" icon="ListTree" hue="slate" actions={<Button icon="Pencil" onClick={() => setReading(false)}>Back to editing</Button>} />
        <div className="view-body"><ReadingView sections={live} /></div>
      </div>
    );
  }

  const acts = full.filter((s) => s.act);
  const renderSection = (s: OutlineSection, i: number) => {
    const act = s.act?.id ?? null;
    const closed = !matches && isClosed(act ?? '');
    const end: Spot = { act, parent: null };
    const first = s.beats[0]?.beat.id ?? '';
    // Counts and times describe the whole act, not just what the filters leave.
    const whole = full.find((x) => (x.act?.id ?? null) === act) ?? s;
    const at = acts.findIndex((x) => x.act?.id === act);
    return (
      <section key={act ?? '-'} className={cx('ol-act', !act && 'is-loose')}>
        {act
          ? <ActHead id={act} number={at + 1} count={flatten(whole.beats).length} minutes={sumMinutes(whole.beats)} closed={closed} open={open.has(act)} first={first} detailed={look.detailed} dots={look.dots} faded={focus.level(act) === 'out'}
              canUp={at > 0} canDown={at < acts.length - 1} onOpen={toggleOpen} onFold={toggleAct} onMove={moveAct} />
          : <header className="ol-act-head" data-drop="head" data-act="" data-first={closed ? '' : first}>
              <span className="ol-act-number" aria-hidden />
              <h2 className={cx('head grow', focus.active && flatten(whole.beats).every((n) => focus.level(n.beat.id) === 'out') && 'is-unfocused')}>Not in an act</h2>
              {/* These beats can only be folded away while an act is in focus. */}
              {focusedAct && !matches
                ? <button type="button" className="ol-moments" aria-expanded={!closed} aria-label={`${closed ? 'Show' : 'Hide'} the beats not in an act`} onClick={() => toggleAct('')}><Icon name="ChevronRight" size="sm" />{plural(flatten(whole.beats).length, 'beat')}</button>
                : <span className="meta">{plural(flatten(whole.beats).length, 'beat')}</span>}
            </header>}
        {!closed && (
          <>
            <BeatList nodes={s.beats} act={act} parent={null} look={look} firstSection={i === 0} lastSection={i === sections.length - 1} />
            {!filtering && (
              <div className="ol-end" data-drop="end" data-act={act ?? ''}>
                {addKey(addingAt) === spotKey(end)
                  ? <AddLine key={spotKey(end)} adding={adding} />
                  : <Button variant="ghost" size="sm" icon="Plus" onClick={() => setAddingAt(end)}>Add beat</Button>}
              </div>
            )}
          </>
        )}
      </section>
    );
  };

  return (
    <div className="view">
      <ViewHeader title="Outline" icon="ListTree" hue="slate" actions={live.length > 0 && <Button icon="BookOpen" onClick={() => setReading(true)}>Read</Button>}>
        {(!empty || cutCount > 0) && (
          <Toolbar>
            <SearchInput value={search} onChange={setSearch} placeholder="Search beats" />
            <FilterMenu label="Status" value={filters.status} onChange={(status) => setFilters({ ...filters, status })} options={MATURITY.filter((m) => showCut || m.value !== 'cut')} />
            <FilterMenu label="Weight" value={filters.weight} onChange={(weight) => setFilters({ ...filters, weight })} options={WEIGHTS} />
            <FilterMenu label="Characters" value={filters.characters} onChange={(characters) => setFilters({ ...filters, characters })} options={used('characters')} />
            <FilterMenu label="Locations" value={filters.locations} onChange={(locations) => setFilters({ ...filters, locations })} options={used('locations')} />
            {filtering && <><Button variant="ghost" size="sm" icon="X" onClick={clearFilters}>Clear</Button><span className="meta">{matches?.size ?? 0} of {all.length}</span></>}
            <span className="spacer" />
            {(cutCount > 0 || showCut) && <Button variant="ghost" size="sm" icon={showCut ? 'EyeOff' : 'Eye'} aria-pressed={showCut} onClick={() => setShowCut(!showCut)}>{showCut ? 'Hide cut' : `Show ${cutCount} cut`}</Button>}
            <Button variant="ghost" size="sm" onClick={expandAll}>Expand all</Button>
            <Button variant="ghost" size="sm" onClick={collapseAll}>Collapse all</Button>
            <SegmentedControl label="Detail" value={density} onChange={setDensity} options={[{ value: 'titles', label: 'Titles' }, { value: 'summaries', label: 'Summaries' }]} />
          </Toolbar>
        )}
      </ViewHeader>
      <div className="view-body" ref={scroller}>
        {live.some((s) => s.beats.length > 0) && <Pacing sections={live} onGo={goTo} />}
        <div className="ol-doc" ref={doc}>
          {empty && addingAt === null && (
            <EmptyState icon="ListTree" hue="slate" title="No acts or beats yet"
              actions={<><Button variant="primary" icon="Plus" onClick={() => setAddingAt('act')}>Add an act</Button><Button icon="Plus" onClick={() => setAddingAt({ act: null, parent: null })}>Add a beat</Button></>} />
          )}
          {empty && addingAt !== null && addingAt !== 'act' && <AddLine key={addKey(addingAt)} adding={adding} />}
          {!empty && sections.length === 0 && (
            <EmptyState icon="Search" title="No beats match" actions={<Button onClick={clearFilters}>Clear search and filters</Button>} />
          )}
          {sections.map(renderSection)}
          {!filtering && (addingAt === 'act'
            ? <AddLine key="act" adding={adding} act />
            : !empty && <Button icon="Plus" className="ol-add-act" onClick={() => setAddingAt('act')}>Add act</Button>)}
          {drag.layer}
        </div>
      </div>
    </div>
  );
}
