// The list page of any collection (#/<slug>/c/<collection>): rows that read and expand in place, nested or
// flat, or a table or cards; grouped, sorted and filtered by anything in the schema. Remembered per collection.
// `?open=<id>` in the address goes to one entry: its group unfolded, its row open and in view.

import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { CollectionDef, FieldDef } from '../../../shared/schema.ts';
import { optionLabel } from '../../../shared/options.ts';
import { connectionGroups, ConnectionList, createAndOpen, EntityActions, EntityCard, EntityChip, NewButton, StatusChip } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useReviewing } from '../../lib/changes.ts';
import { focusCut, litBeats, useFocusTarget, useViewFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate, setQuery, useRoute } from '../../lib/router.ts';
import { useCollection, useIndex, useBadger } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import { asString, asStrings, cx, plural, sameJson } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { focusRows, FocusSplit } from '../../shell/FocusControl.tsx';
import { StorySpine, useStoryModel } from '../../story/StorySpine.tsx';
import { Button, Chip, EmptyState, Icon, IconButton, Popover, SearchInput, SegmentedControl, Select, Toolbar, ViewHeader } from '../../ui/index.ts';
import type { Choice } from '../../ui/index.ts';
import { BulkBar, ColumnControl, SaveView, SortControl, ViewTabs } from './controls.tsx';
import { AddFilter, FilterChips } from './FilterBar.tsx';
import { applyFilters, filterPreset } from './filters.ts';
import { ListRow } from './ListRow.tsx';
import type { RowActions } from './ListRow.tsx';
import { Check, QuickAdd } from './parts.tsx';
import {
  columnsOf, defaultState, fieldOf, groupEntities, groupKeysOf, groupOptions, groupPreset, nameOf, reviveState, reviveViews, sortEntities, stateField, treeField, treeRows,
} from './query.ts';
import type { Context, Group, LayoutKind, ListState, SavedView } from './query.ts';
import { connectedIds, rowInfo } from './rowInfo.ts';
import type { RowInfo } from './rowInfo.ts';
import { matchEntry, searchTexts, wordsOf } from './search.ts';
import type { Snippet } from './search.ts';
import { TableHead, TableRow } from './TableRows.tsx';
import './CollectionView.css';

/** Entries about the planning itself do not belong to one version of the story. */
const NEVER_BRANCHED: CollectionKey[] = ['branches', 'requests', 'questions', 'ideas', 'inspirations'];
/** Above this many beats a row's story line would be too fine to read. */

interface Stored { view: string | null; state: unknown }

/** The list as it was when she came to it: what the places of its rows are worked out from while she is using it. */
interface Held { sig: string; all: Entity[]; context: Context; focus: StoryFocus }

const NO_ENTRIES: Entity[] = [];
/** How long the pointer and the focus must have been away before the rows may move, so that crossing a gap does not count. */
const LET_GO_MS = 300;

/** Which rows are open: kept for this browser session, per project and collection. */
function useOpenRows(type: string): [ReadonlySet<string>, (next: Set<string>) => void] {
  const { slug } = useRoute();
  const key = `badger.open.${slug}.${type}`;
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    try { return new Set(asStrings(JSON.parse(sessionStorage.getItem(key) ?? '[]'))); } catch { return new Set(); }
  });
  const set = useCallback((next: Set<string>) => {
    setOpen(next);
    try { sessionStorage.setItem(key, JSON.stringify([...next])); } catch { /* storage disabled: not remembered */ }
  }, [key]);
  return [open, set];
}

/** Always the latest value, for callbacks that must keep their identity. */
function useLatest<T>(value: T) {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

function toggled<T>(set: ReadonlySet<T>, value: T): Set<T> {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
}

function GroupLabel({ group, groupBy, def }: { group: Group; groupBy: string; def: CollectionDef }) {
  const { value } = group;
  const f = fieldOf(def, groupBy);
  if (groupBy === 'branch' && !value) return <span className="strong">Shared by all branches</span>;
  if (!value) return <span className="muted strong">{groupOptions(def).find((o) => o.value === groupBy)?.label ?? groupBy}: not set</span>;
  if (groupBy === 'status') return <StatusChip status={value} />;
  if (groupBy === 'tag') return <Chip outline icon="Tag">{value}</Chip>;
  if (groupBy === 'act' || groupBy === 'branch' || f?.type === 'ref' || f?.type === 'refs') return <EntityChip id={value} />;
  const option = f?.options?.find((o) => o.value === value);
  return <Chip hue={option?.hue}>{f ? optionLabel(f, value) : value}</Chip>;
}

function Browser({ def }: { def: CollectionDef }) {
  const type = def.key;
  const all = useCollection(type);
  const total = useBadger((s) => s.index.byType[type]?.length ?? 0);
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const review = useBadger((s) => s.review);
  const story = useStoryModel();
  const focus = useViewFocus();
  const reviewing = useReviewing();
  const target = useFocusTarget();
  const ready = useBadger((s) => s.ready);
  const loaded = useBadger((s) => s.slug);
  const route = useRoute();
  const { sel } = route;
  /** An entry another page asks for by name: #/<slug>/c/<collection>?open=<id>. */
  const wanted = route.query.open;

  const [stored, setStored] = usePref<Stored | null>(`list.${type}`, null);
  const [savedViews, setSavedViews] = usePref<unknown>(`list.${type}.views`, null);
  const [closedGroups, setClosedGroups] = usePref<string[]>(`list.${type}.closed`, []);
  const [foldedIds, setFoldedIds] = usePref<string[]>(`list.${type}.folded`, []);
  const [open, setOpen] = useOpenRows(type);
  const [tableOpen, setTableOpen] = useState<ReadonlySet<string>>(() => new Set());
  const toggleInTable = useCallback((id: string) => setTableOpen((cur) => toggled(cur, id)), []);
  const [search, setSearch] = useState('');
  const [selection, setSelection] = useState<ReadonlySet<string>>(() => new Set());
  const [adding, setAdding] = useState<string | null>(null);
  const [links, setLinks] = useState<{ anchor: HTMLElement; id: string; type: CollectionKey | null; except?: ReadonlySet<string> } | null>(null);
  /** An entry asked for by name, shown even where the filters or the search hide it. `at` is what those were then: once she changes them, they decide again. */
  const [pin, setPin] = useState<{ id: string; at: string } | null>(null);
  /** The row to bring into view. `n` makes asking for the same row a second time count. */
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const query = useDeferredValue(search);
  const body = useRef<HTMLDivElement>(null);

  const state = useMemo(() => reviveState(stored?.state, def), [stored, def]);
  const views = useMemo(() => reviveViews(savedViews, def), [savedViews, def]);
  const activeView = views.find((v) => v.id === stored?.view) ?? null;
  const update = (patch: Partial<ListState>) => setStored({ view: activeView?.id ?? null, state: { ...state, ...patch } });
  const { layout, groupBy } = state;
  const tree = layout === 'tree';
  const narrowed = useMemo(() => JSON.stringify([state.filters, search.trim()]), [state.filters, search]);
  const pinned = pin && pin.at === narrowed ? pin.id : null;

  // ── What is shown ──
  const infoBefore = useRef(new Map<string, RowInfo>());
  const info = useMemo(() => (infoBefore.current = rowInfo(all.map((e) => e.id), index, branch, infoBefore.current)), [all, index, branch]);
  const context = useMemo<Context>(() => ({ def, index, branch, story, review, linkCount: (id) => info.get(id)?.total ?? 0, now: Date.now() }), [def, index, branch, story, review, info]);
  const words = useMemo(() => wordsOf(query), [query]);
  const searching = words.length > 0;

  // ── Holding still ──
  // While she is using the list (the pointer over it, or the keyboard focus in it) every row keeps its place: a change that
  // arrives from an agent must not move another row under her click. The order, the groups, the nesting and the lines between
  // them are then worked out from the entries as they were when she came to the list. What a row shows is always the entry as
  // it is now. Whatever she changes about the view herself (sort, groups, filters, search, the Changes switch, the focus) takes
  // the entries as they are at that moment, so it applies at once.
  const viewSig = useMemo(() => JSON.stringify([branch, reviewing, target, state, search.trim()]), [branch, reviewing, target, state, search]);
  if (held && held.sig !== viewSig) setHeld({ sig: viewSig, all, context, focus });
  const was = held?.sig === viewSig ? held : null;
  const latest = useLatest<Held>({ sig: viewSig, all, context, focus });
  const isHeld = useLatest(!!held);
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inUse = useCallback(() => { if (!isHeld.current) setHeld(latest.current); }, [isHeld, latest]);
  const letGoSoon = useCallback(() => {
    const ask = () => {
      const view = body.current;
      // Still in use: the pointer came back, or the focus is in the list. Leaving it the next time asks again.
      if (!view || view.matches(':hover') || view.contains(document.activeElement)) return;
      // A menu that a row opened is drawn outside the list, but it belongs to that row.
      if (document.querySelector('.ui-popover, .ui-overlay')) { settling.current = setTimeout(ask, LET_GO_MS); return; }
      setHeld(null);
    };
    clearTimeout(settling.current);
    settling.current = setTimeout(ask, LET_GO_MS);
  }, []);
  useEffect(() => () => clearTimeout(settling.current), []);
  /** What the places are worked out from. `fresh` are entries that came while the list was held: they go after the others. */
  const order = useMemo(() => {
    if (!was) return { all, fresh: NO_ENTRIES, context, focus };
    const known = new Set(was.all.map((e) => e.id));
    return { all: was.all.filter((e) => info.has(e.id)), fresh: all.filter((e) => !known.has(e.id)), context: was.context, focus: was.focus };
  }, [was, all, info, context, focus]);
  /** The entry as it is now, for one that the order was worked out from. */
  const asNow = useCallback((e: Entity) => (was ? index.byId.get(e.id) ?? e : e), [was, index]);

  const texts = useMemo(() => {
    if (!searching) return null;
    const of = (list: Entity[], from: Context['index']) => list.map((e) => [e.id, searchTexts(e, def, from)] as const);
    return new Map([...of(order.all, order.context.index), ...of(order.fresh, index)]);
  }, [searching, order, def, index]);
  const inOrder = useMemo(() => sortEntities(order.all, { sort: state.sort, then: state.then }, order.context), [order.all, order.context, state.sort, state.then]);
  // The focus comes before any sorting: what belongs to it first, everything else below. A tree keeps its own order and
  // only fades what is not in focus: sorted by focus, an entry would be torn from the ones inside it or be listed twice.
  const sorted = useMemo(() => {
    const list = tree ? inOrder : order.focus.sort(inOrder);
    return order.fresh.length ? [...list, ...order.fresh] : list;
  }, [tree, inOrder, order.focus, order.fresh]);
  const { laid, snippets, forced } = useMemo(() => {
    const found = new Map<string, Snippet>();
    const said = (e: Entity) => {
      if (!texts) return true;
      const hit = matchEntry(texts.get(e.id) ?? [], words);
      if (hit?.snippet) found.set(e.id, hit.snippet);
      return !!hit;
    };
    const { fresh } = order;
    // What came while the list was held is not in what the list is held as, so the filters look at it as it is now.
    const kept = (fresh.length
      ? [...applyFilters(sorted.slice(0, sorted.length - fresh.length), state.filters, order.context), ...applyFilters(fresh, state.filters, context)]
      : applyFilters(sorted, state.filters, order.context)).filter(said);
    if (!pinned || kept.some((e) => e.id === pinned) || !sorted.some((e) => e.id === pinned)) return { laid: kept, snippets: found, forced: false };
    // In its own place in the order, not at the end.
    const ids = new Set(kept.map((e) => e.id)).add(pinned);
    return { laid: sorted.filter((e) => ids.has(e.id)), snippets: found, forced: true };
  }, [sorted, order, state.filters, context, texts, words, pinned]);
  const shown = useMemo(() => (was ? laid.map(asNow) : laid), [was, laid, asNow]);
  const shownIds = useMemo(() => new Set(laid.map((e) => e.id)), [laid]);
  const filtering = state.filters.length > 0 || searching;
  const folded = useMemo(() => new Set(searching ? [] : foldedIds), [searching, foldedIds]);
  const rows = useMemo(() => {
    const list = tree ? treeRows(sorted, shownIds, folded) : [];
    return was ? list.map((r) => ({ ...r, entity: asNow(r.entity) })) : list;
  }, [tree, sorted, shownIds, folded, was, asNow]);
  /** Best rank in a group. An act without beats yet counts for itself. */
  const groupRank = useCallback((g: Group) => (g.items.length ? Math.min(...g.items.map((e) => order.focus.rank(e.id))) : g.value ? order.focus.rank(g.value) : 2), [order.focus]);
  const groups = useMemo(() => {
    const list = tree ? [] : groupEntities(laid, groupBy, order.context, !filtering);
    const ranked = order.focus.active ? list.map((g) => ({ g, rank: groupRank(g) })).sort((a, b) => a.rank - b.rank).map((x) => x.g) : list;
    return was ? ranked.map((g) => ({ ...g, items: g.items.map(asNow) })) : ranked;
  }, [tree, laid, groupBy, order.context, order.focus, filtering, groupRank, was, asNow]);
  const inFocus = useMemo(() => (focus.active ? shown.filter((e) => focus.level(e.id) === 'in').length : 0), [shown, focus]);
  const closed = useMemo(() => new Set(closedGroups), [closedGroups]);
  // When nothing has a value to group by, one "none" heading over everything would only be in the way.
  const headed = !!groupBy && !(groups.length === 1 && !groups[0].value && groupBy !== 'branch');
  const groupKey = (g: Group) => `${groupBy}:${g.key}`;
  /** The heading of a group names an entry, which its rows then need not name again. */
  const groupIsEntry = groupBy === 'act' || groupBy === 'branch' || ['ref', 'refs'].includes(fieldOf(def, groupBy)?.type ?? '');

  const facts = useMemo(() => {
    const keys = def.listDefaults?.facts;
    const list = keys ? keys.flatMap((k): FieldDef[] => { const f = fieldOf(def, k); return f ? [f] : []; }) : def.fields.filter((f) => f.card);
    // The state has its own place on a row, where the maturity is on other lists.
    return list.filter((f) => (tree || f.key !== groupBy) && !(tree && f.key === 'parent') && f !== stateField(def));
  }, [def, groupBy, tree]);
  const columns = useMemo(() => columnsOf(state, def), [state, def]);
  const hideFields = useMemo(() => (groupBy ? [groupBy] : undefined), [groupBy]);

  // ── Order on screen, for ranges and "select all" ──
  const onScreen = tree ? rows.filter((r) => !r.context).map((r) => r.entity.id) : groups.filter((g) => !headed || !closed.has(groupKey(g))).flatMap((g) => g.items.map((e) => e.id));
  const picked = useMemo(() => shown.filter((e) => selection.has(e.id)), [shown, selection]);
  const clearSelection = useCallback(() => setSelection(new Set()), []);
  useEscape(picked.length > 0, clearSelection);

  const now = useLatest({ open, setOpen, onScreen, foldedIds, setFoldedIds, selection, closedGroups, setClosedGroups, index, context, tree, layout, groupBy, narrowed });
  const anchorId = useRef<string | null>(null);
  const act = useMemo<RowActions>(() => ({
    toggle: (id) => now.current.setOpen(toggled(now.current.open, id)),
    select: (id, range) => {
      const { selection: cur, onScreen: order } = now.current;
      const on = !cur.has(id);
      const next = new Set(cur);
      const from = range && anchorId.current ? order.indexOf(anchorId.current) : -1;
      const to = order.indexOf(id);
      if (from >= 0 && to >= 0) for (const x of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(x);
      else if (on) next.add(id);
      else next.delete(id);
      anchorId.current = id;
      setSelection(next);
    },
    links: (anchor, id, kind, except) => setLinks((l) => (l?.anchor === anchor ? null : { anchor, id, type: kind, except })),
    fold: (id) => now.current.setFoldedIds([...toggled(new Set(now.current.foldedIds), id)]),
    addInside: (id) => {
      setAdding(id);
      if (now.current.foldedIds.includes(id)) now.current.setFoldedIds(now.current.foldedIds.filter((x) => x !== id));
    },
  }), [now]);

  // ── Going to one entry ──
  /** Puts an entry on the page whatever is in the way: unfolds what it is under, opens it in place and brings it into view. Nothing she has set is cleared. */
  const reveal = useCallback((id: string) => {
    const s = now.current;
    const e = s.index.byId.get(id);
    if (!e || e.type !== type) return;
    setPin({ id, at: s.narrowed });
    if (s.tree) {
      const above = new Set<string>();
      for (let up = asString(e.parent); up && !above.has(up); up = asString(s.index.byId.get(up)?.parent)) above.add(up);
      if (s.foldedIds.some((x) => above.has(x))) s.setFoldedIds(s.foldedIds.filter((x) => !above.has(x)));
    } else {
      const keys = new Set(groupKeysOf(e, s.groupBy, s.context).map((k) => `${s.groupBy}:${k}`));
      if (s.closedGroups.some((k) => keys.has(k))) s.setClosedGroups(s.closedGroups.filter((k) => !keys.has(k)));
    }
    if (s.layout === 'table') setTableOpen((cur) => (cur.has(id) ? cur : new Set(cur).add(id)));
    else if (!s.open.has(id)) s.setOpen(new Set(s.open).add(id));
    setJump((last) => ({ id, n: (last?.n ?? 0) + 1 }));
  }, [now, type]);

  useEffect(() => {
    const view = body.current;
    if (!jump || !view) return;
    let frame = 0;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watcher: ResizeObserver | undefined;
    const LET_GO = ['wheel', 'pointerdown', 'touchmove', 'keydown'] as const;
    const letGo = () => {
      watcher?.disconnect();
      clearTimeout(timer);
      for (const name of LET_GO) view.removeEventListener(name, letGo);
    };
    // The row may still be on its way: its group was folded, or the filters were hiding it.
    const look = () => {
      const el = view.querySelector<HTMLElement>(`[data-row="${CSS.escape(jump.id)}"]`);
      if (!el) { if (++tries < 20) frame = requestAnimationFrame(look); return; }
      // The top of the row goes to the top of the page, so that all of it shows when it fits. Near the end of the list the page can
      // scroll that far only once the open row has its full height, so the row is put there again while it and the rows around it
      // still grow: for a moment, or until she scrolls herself.
      const put = () => el.scrollIntoView({ block: 'start' });
      put();
      watcher = new ResizeObserver(put);
      watcher.observe(el);
      if (el.parentElement) watcher.observe(el.parentElement);
      timer = setTimeout(letGo, 1500);
      for (const name of LET_GO) view.addEventListener(name, letGo, { passive: true });
    };
    look();
    return () => { cancelAnimationFrame(frame); letGo(); };
  }, [jump]);

  // Taken out of the address once it is done, so that asking for the same entry again counts and coming back to this page does not jump.
  // Coming from another project, the store still holds that one for a moment: the entry is looked for only in the project the address names.
  const here = ready && loaded === route.slug;
  useEffect(() => {
    if (!wanted || !here) return;
    reveal(wanted);
    setQuery({ open: null });
  }, [wanted, here, reveal]);

  const pinnedEntry = pinned ? index.byId.get(pinned) : undefined;
  /** Asked for, but it exists only in a branch that is not the one on the page. */
  const elsewhere = !!pinnedEntry && pinnedEntry.type === type && !info.has(pinnedEntry.id);

  // ── Adding ──
  // The dialog offers the active branch itself; adding in place has nowhere to ask, so it is filled in.
  const asked: Preset = filterPreset(state.filters, def);
  const base: Preset = { ...(branch && !NEVER_BRANCHED.includes(type) ? { branches: [branch] } : {}), ...asked };
  const presetFor = (more: Preset): Preset => {
    const tags = [...new Set([...asStrings(base.tags), ...asStrings(more.tags)])];
    return { ...base, ...more, ...(tags.length ? { tags } : {}) };
  };
  const onAdded = (e: Entity) => {
    const hidden = applyFilters([e], state.filters, context).length === 0 || (texts && !matchEntry(searchTexts(e, def, index), words));
    if (hidden) toast(`Added "${asString(e.name)}"`, { tone: 'ok', detail: 'The current filters hide it from this list.', action: { label: 'Show it', run: () => reveal(e.id) } });
  };

  const clearFilters = () => { setSearch(''); if (state.filters.length) update({ filters: [] }); };
  const usual = useMemo(() => defaultState(def), [def]);
  const customised = !sameJson(state, usual);
  const pickView = (v: SavedView | null) => setStored(v ? { view: v.id, state: v.state } : null);
  const saveView = (name: string) => {
    const view: SavedView = { id: `v${Date.now().toString(36)}`, name, state };
    setSavedViews([...views, view]);
    setStored({ view: view.id, state });
  };

  const expandable = layout === 'list' || tree;
  const allOpen = expandable && onScreen.length > 0 && onScreen.every((id) => open.has(id));
  const toggleAll = () => {
    const next = new Set(open);
    for (const id of onScreen) if (allOpen) next.delete(id); else next.add(id);
    setOpen(next);
  };
  const groupKeys = headed ? groups.map(groupKey) : [];
  const allFolded = groupKeys.length > 0 && groupKeys.every((k) => closed.has(k));
  const foldGroups = () => {
    const here = new Set(groupKeys);
    // What is folded under another way of grouping stays as it is.
    setClosedGroups(allFolded ? closedGroups.filter((k) => !here.has(k)) : [...new Set([...closedGroups, ...groupKeys])]);
  };

  const flowing = type === 'beats' && layout === 'list' && state.sort.key === 'story' && !state.sort.desc;
  const nests = !!treeField(def);
  const types = useMemo(() => [type], [type]);
  const parentShown = facts.some((f) => f.key === 'parent');

  const row = (e: Entity, key: string, extra?: { depth: number; unfolded: boolean | undefined; context: boolean }, group?: string): ReactNode => {
    const snippet = snippets.get(e.id);
    const parent = nests && !extra && !parentShown ? index.byId.get(asString(e.parent)) : undefined;
    return (
      <ListRow
        key={key} e={e} info={info.get(e.id)} facts={facts} open={open.has(e.id)} checked={selection.has(e.id)} act={act} words={words}
        snippetLabel={snippet?.label} snippet={snippet?.text} inside={parent && asString(parent.name)} group={group} {...extra}
        faded={!extra?.context && focus.level(e.id) === 'out'} flow={flowing ? (story.topOf.get(e.id) === e.id ? 'beat' : 'moment') : undefined}
      />
    );
  };

  const cardGrid = (items: Entity[], group?: string): ReactNode => (
    <div className="grid-cards lst-cards">
      {items.map((e) => (open.has(e.id) ? (
        // An open card is the entry as a list row has it, across the whole grid. A click on its head closes it.
        <div key={e.id} className="lst-cardopen">{row(e, e.id, undefined, group)}</div>
      ) : (
        <div key={e.id} className={cx('lst-card', focus.level(e.id) === 'out' && 'is-unfocused')} data-row={e.id}>
          <Check checked={selection.has(e.id)} name={asString(e.name) || e.id} onToggle={(range) => act.select(e.id, range)} />
          <EntityCard entity={e} hideFields={hideFields} onClick={act.toggle} />
          <EntityActions id={e.id} className="ent-quiet is-corner" />
        </div>
      )))}
    </div>
  );

  const groupItems = (g: Group): ReactNode => {
    const heading = (groupIsEntry && g.value) || undefined;
    // The line between what is in focus and what is not stands where the order was worked out, like the rows.
    if (layout !== 'cards') return focusRows(g.items, order.focus, (e) => row(e, e.id, undefined, heading));
    const cut = focusCut(g.items, order.focus);
    return cut < 0 ? cardGrid(g.items, heading) : <>{cardGrid(g.items.slice(0, cut), heading)}<FocusSplit text={order.focus.rest} />{cardGrid(g.items.slice(cut), heading)}</>;
  };
  /** The first group with nothing of the focus in it, when there are others before it. */
  const cutGroup = order.focus.active && headed ? groups.findIndex((g) => groupRank(g) === 2) : -1;

  const groupHead = (g: Group): ReactNode => {
    const key = groupKey(g);
    const isOpen = !closed.has(key);
    // Where no field of a new entry can put it into the group, the "+" would add it somewhere else.
    const takesNew = !g.value || Object.keys(groupPreset(groupBy, g.value, def)).length > 0;
    const addingHere = adding === `group:${key}`;
    return (
      <div className="lst-grouphead">
        <button type="button" className="lst-fold" aria-expanded={isOpen} aria-label={isOpen ? 'Fold group' : 'Unfold group'} onClick={() => setClosedGroups([...toggled(closed, key)])}><Icon name="ChevronRight" size="sm" /></button>
        <GroupLabel group={g} groupBy={groupBy} def={def} />
        <span className="meta">{g.items.length}</span>
        {/* The name box stands in the heading itself: that is where she is, also while the heading is stuck far from the top of its group. */}
        {addingHere && <QuickAdd def={def} start inHead preset={presetFor(groupPreset(groupBy, g.value, def))} onAdded={onAdded} onClose={() => setAdding(null)} />}
        <button type="button" className="lst-groupfill" tabIndex={-1} aria-hidden onClick={() => setClosedGroups([...toggled(closed, key)])} />
        {takesNew && !addingHere && (
          <IconButton icon="Plus" size="sm" label={`New ${def.singular.toLowerCase()} in this group`} className="lst-quiet"
            onClick={() => { setAdding(`group:${key}`); if (!isOpen) setClosedGroups(closedGroups.filter((k) => k !== key)); }} />
        )}
      </div>
    );
  };

  const layouts: Choice<LayoutKind>[] = [
    { value: 'list', label: 'List', icon: 'Rows3' },
    ...(nests ? [{ value: 'tree' as const, label: 'Tree', icon: 'ListTree' }] : []),
    { value: 'table', label: 'Table', icon: 'Table2' },
    { value: 'cards', label: 'Cards', icon: 'LayoutGrid' },
  ];

  const content = (): ReactNode => {
    if (shown.length === 0 && filtering) {
      return <div className="lst-nothing"><span className="muted">Nothing matches.</span><Button size="sm" onClick={clearFilters}>Clear filters</Button></div>;
    }
    if (tree) {
      return (
        <div className="lst-surface">
          {rows.flatMap(({ entity: e, depth, open: unfolded, context: ghost }) => [
            row(e, e.id, { depth, unfolded, context: ghost }),
            adding === e.id && <QuickAdd key={`${e.id}+`} def={def} start depth={depth + 1} onClose={() => setAdding(null)} onAdded={onAdded} preset={presetFor({ parent: e.id, ...(e.branches?.length ? { branches: e.branches } : {}) })} />,
          ])}
          <QuickAdd def={def} preset={presetFor({})} onAdded={onAdded} />
        </div>
      );
    }
    if (layout === 'table') {
      return (
        <table className="ent-table lst-table">
          <TableHead def={def} columns={columns} sort={state.sort} onSort={(sort) => update({ sort })} />
          {groups.map((g, n) => {
            const cut = focusCut(g.items, order.focus);
            return (
            <tbody key={g.key}>
              {n > 0 && n === cutGroup && <tr><td colSpan={columns.length + 2} className="lst-splitcell"><FocusSplit text={order.focus.rest} /></td></tr>}
              {headed && <tr className="lst-grouprow"><td colSpan={columns.length + 2}>{groupHead(g)}</td></tr>}
              {!(headed && closed.has(groupKey(g))) && (
                <>
                  {g.items.map((e, i) => (
                    <Fragment key={e.id}>
                      {i === cut && <tr><td colSpan={columns.length + 2} className="lst-splitcell"><FocusSplit text={order.focus.rest} /></td></tr>}
                      <TableRow e={e} info={info.get(e.id)} columns={columns} checked={selection.has(e.id)} words={words} faded={focus.level(e.id) === 'out'} group={(groupIsEntry && g.value) || undefined} onSelect={act.select} onLinks={act.links} open={tableOpen.has(e.id)} onToggle={toggleInTable} />
                    </Fragment>
                  ))}
                </>
              )}
            </tbody>
            );
          })}
          <tbody><tr><td colSpan={columns.length + 2} className="lst-addcell"><QuickAdd def={def} preset={presetFor({})} onAdded={onAdded} /></td></tr></tbody>
        </table>
      );
    }
    return (
      <div className={layout === 'list' ? 'lst-surface' : 'lst-cardlist'}>
        {groups.map((g, n) => (
          <Fragment key={g.key}>
          {n > 0 && n === cutGroup && <FocusSplit text={order.focus.rest} />}
          <section className="lst-group">
            {headed && groupHead(g)}
            {!(headed && closed.has(groupKey(g))) && groupItems(g)}
          </section>
          </Fragment>
        ))}
        <QuickAdd def={def} preset={presetFor({})} onAdded={onAdded} />
      </div>
    );
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); if (search) setSearch(''); else e.currentTarget.blur(); }
  };

  const linkGroups = useMemo(() => {
    if (!links) return [];
    const live = connectedIds(links.id, index, branch);
    return connectionGroups(links.id, index)
      .filter((g) => !links.type || g.type === links.type)
      .map((g) => ({ ...g, items: g.items.filter((x) => live.has(x.id) && !links.except?.has(x.id)) })).filter((g) => g.items.length);
  }, [links, index, branch]);
  const closeLinks = useCallback(() => setLinks(null), []);

  const beatIds = useMemo(() => (type !== 'beats' ? undefined : filtering ? shown.map((e) => e.id) : litBeats(focus)), [type, filtering, shown, focus]);

  return (
    <div className="view lst">
      <ViewHeader title={def.plural} icon={def.icon} hue={def.hue} actions={<NewButton type={type} preset={asked} />}>
        {views.length > 0 && <ViewTabs def={def} views={views} active={activeView?.id ?? null} changed={!!activeView && !sameJson(activeView.state, state)} current={state} onPick={pickView} onChange={setSavedViews} />}
        {total > 0 && (
          <Toolbar>
            <SearchInput value={search} onChange={setSearch} onKeyDown={onSearchKey} placeholder={`Search ${def.plural.toLowerCase()}`} />
            <AddFilter filters={state.filters} onChange={(filters) => update({ filters })} c={context} />
            <span className="meta">{filtering ? `${shown.length} of ${all.length}` : plural(all.length, 'entry', 'entries')}{total > all.length && `, ${total - all.length} in other branches`}{focus.active && ` · ${focus.tell(inFocus)}`}</span>
            <span className="spacer" />
            {groupKeys.length > 0 && <Button size="sm" variant="ghost" icon={allFolded ? 'Maximize2' : 'Minimize2'} onClick={foldGroups}>{allFolded ? 'Unfold groups' : 'Fold groups'}</Button>}
            {expandable && onScreen.length > 0 && <Button size="sm" variant="ghost" icon={allOpen ? 'ChevronUp' : 'ChevronDown'} onClick={toggleAll}>{allOpen ? 'Close all entries' : 'Open all entries'}</Button>}
            {layout === 'table' && <ColumnControl def={def} columns={columns} onChange={(next) => update({ columns: next })} />}
            {!tree && <Select size="sm" label="Group by" value={groupBy} placeholder="No groups" onChange={(next) => update({ groupBy: next })} options={groupOptions(def).map((o) => ({ value: o.value, label: `Group: ${o.label}` }))} />}
            <SortControl def={def} state={state} onChange={update} />
            <SegmentedControl label="Layout" iconOnly options={layouts} value={layout} onChange={(next) => update({ layout: next })} />
          </Toolbar>
        )}
        {total > 0 && (state.filters.length > 0 || (customised && !activeView)) && (
          <div className="lst-active">
            <FilterChips filters={state.filters} onChange={(filters) => update({ filters })} c={context} />
            {state.filters.length > 0 && <Button size="sm" variant="ghost" onClick={clearFilters}>Clear all</Button>}
            <SaveView onSave={saveView} />
            {customised && !activeView && <Button size="sm" variant="ghost" icon="RotateCcw" onClick={() => pickView(null)}>Reset</Button>}
          </div>
        )}
      </ViewHeader>
      {/* Above the part that scrolls, so that it is still there once the page has gone to the entry. */}
      {forced && pinnedEntry && (
        <div className="lst-notice">
          <span>Showing "{nameOf(pinnedEntry) || pinnedEntry.id}", which the {state.filters.length ? 'filters' : 'search'} would hide.</span>
          <Button size="sm" variant="ghost" onClick={clearFilters}>{state.filters.length ? 'Clear filters' : 'Clear search'}</Button>
          <Button size="sm" variant="ghost" onClick={() => setPin(null)}>Hide it</Button>
        </div>
      )}
      {elsewhere && pinnedEntry && (
        <div className="lst-notice">
          <span>"{nameOf(pinnedEntry) || pinnedEntry.id}" is in another branch, so it is not in this list.</span>
          <Button size="sm" variant="ghost" onClick={() => setPin(null)}>Dismiss</Button>
        </div>
      )}
      <div className={cx('view-body', picked.length > 0 && 'is-selecting')} ref={body} onPointerMove={inUse} onPointerLeave={letGoSoon} onFocus={inUse} onBlur={letGoSoon}>
        {type === 'beats' && story.count > 0 && <div className="lst-story"><StorySpine size="md" highlight={beatIds} selected={sel} onPick={reveal} /></div>}
        {all.length === 0 ? (
          <EmptyState icon={def.icon} hue={def.hue} title={total ? `No ${def.plural.toLowerCase()} in this branch yet` : `No ${def.plural.toLowerCase()} yet`}
            actions={<Button variant="primary" icon="Plus" onClick={() => { void createAndOpen(type, asked); }}>Add the first {def.singular.toLowerCase()}</Button>} />
        ) : content()}
        <DeletedLine types={types} />
      </div>
      {picked.length > 0 && <BulkBar def={def} picked={picked} total={shown.length} onAll={() => setSelection(shownIds)} onClear={clearSelection} />}
      <Popover open={!!links && linkGroups.length > 0} onClose={closeLinks} anchor={links?.anchor ?? null} placement="bottom-end" width="24rem" label="Connections">
        <div className="lst-links">
          <div className="row"><span className="strong grow truncate">{asString(index.byId.get(links?.id ?? '')?.name)}</span><IconButton icon="X" size="sm" label="Close" onClick={closeLinks} /></div>
          <ConnectionList groups={linkGroups} />
        </div>
      </Popover>
    </div>
  );
}

export default function CollectionView() {
  const { arg } = useRoute();
  const def = arg && Object.hasOwn(COLLECTION_BY_KEY, arg) ? COLLECTION_BY_KEY[arg as CollectionKey] : undefined;
  if (!def) return <EmptyState icon="Compass" title="There is no such collection" actions={<Button onClick={() => navigate('dashboard')}>Go to the dashboard</Button>} />;
  return <Browser key={def.key} def={def} />;
}
