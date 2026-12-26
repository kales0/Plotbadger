// The list page of any collection (#/<slug>/c/<collection>): rows that read and expand in place, nested or
// flat, or a table or cards; grouped, sorted and filtered by anything in the schema. Remembered per collection.

import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { CollectionDef, FieldDef } from '../../../shared/schema.ts';
import { optionLabel } from '../../../shared/options.ts';
import { connectionGroups, ConnectionList, createAndOpen, EntityActions, EntityCard, EntityChip, NewButton, StatusChip } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { focusCut, focusTree, litBeats, useViewFocus } from '../../lib/focus.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate, openEntity, useRoute } from '../../lib/router.ts';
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
  columnsOf, defaultState, fieldOf, groupEntities, groupOptions, groupPreset, reviveState, reviveViews, sortEntities, treeField, treeRows,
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

const KEEP_KEYS = 'input, textarea, select, [contenteditable="true"], .ui-popover, .ui-overlay, .ui-segmented, .drawer, .nav, .spine';

/** Up and Down walk along the entries; "/" goes to the search box. */
function useListKeys(body: React.RefObject<HTMLElement | null>, search: React.RefObject<HTMLInputElement | null>) {
  const last = useRef<string | null>(null);
  const move = useCallback((step: number) => {
    const all = [...(body.current?.querySelectorAll<HTMLElement>('[data-nav], .lst-cards button.ent-name') ?? [])];
    if (!all.length) return;
    const keyOf = (el: HTMLElement) => el.closest('[data-row]')?.getAttribute('data-row') ?? null;
    const holder = document.activeElement?.closest('[data-row]');
    let at = holder ? all.findIndex((el) => holder.contains(el)) : last.current ? all.findIndex((el) => keyOf(el) === last.current) : -1;
    if (at < 0) at = step > 0 ? -1 : all.length;
    const next = all[Math.min(all.length - 1, Math.max(0, at + step))];
    last.current = keyOf(next);
    next.focus({ preventScroll: true });
    (next.closest('.lst-head, tr, .lst-card') ?? next).scrollIntoView({ block: 'nearest' });
  }, [body]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.ui-overlay')) return;
      if (e.target instanceof Element && e.target.closest(KEEP_KEYS)) return;
      if (e.key === '/') { e.preventDefault(); search.current?.focus(); search.current?.select(); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [move, search]);
  return move;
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
  const { sel } = useRoute();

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
  const [links, setLinks] = useState<{ anchor: HTMLElement; id: string; type: CollectionKey | null } | null>(null);
  const query = useDeferredValue(search);
  const body = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const move = useListKeys(body, searchBox);

  const state = useMemo(() => reviveState(stored?.state, def), [stored, def]);
  const views = useMemo(() => reviveViews(savedViews, def), [savedViews, def]);
  const activeView = views.find((v) => v.id === stored?.view) ?? null;
  const update = (patch: Partial<ListState>) => setStored({ view: activeView?.id ?? null, state: { ...state, ...patch } });
  const { layout, groupBy } = state;
  const tree = layout === 'tree';

  // ── What is shown ──
  const infoBefore = useRef(new Map<string, RowInfo>());
  const info = useMemo(() => (infoBefore.current = rowInfo(all.map((e) => e.id), index, branch, infoBefore.current)), [all, index, branch]);
  const context = useMemo<Context>(() => ({ def, index, branch, story, review, linkCount: (id) => info.get(id)?.total ?? 0, now: Date.now() }), [def, index, branch, story, review, info]);
  const words = useMemo(() => wordsOf(query), [query]);
  const searching = words.length > 0;
  const texts = useMemo(() => (searching ? new Map(all.map((e) => [e.id, searchTexts(e, def, index)])) : null), [searching, all, def, index]);
  const inOrder = useMemo(() => sortEntities(all, { sort: state.sort, then: state.then }, context), [all, state.sort, state.then, context]);
  // The focus comes before any sorting: what belongs to it first, everything else below.
  const nested = useMemo(() => (tree ? focusTree(inOrder, focus, (e) => asString(e.parent)) : null), [tree, inOrder, focus]);
  const sorted = useMemo(() => nested?.items ?? focus.sort(inOrder), [nested, inOrder, focus]);
  const { shown, snippets } = useMemo(() => {
    const found = new Map<string, Snippet>();
    const kept = applyFilters(sorted, state.filters, context).filter((e) => {
      if (!texts) return true;
      const hit = matchEntry(texts.get(e.id) ?? [], words);
      if (hit?.snippet) found.set(e.id, hit.snippet);
      return !!hit;
    });
    return { shown: kept, snippets: found };
  }, [sorted, state.filters, context, texts, words]);
  const shownIds = useMemo(() => new Set(shown.map((e) => e.id)), [shown]);
  const filtering = state.filters.length > 0 || searching;
  const folded = useMemo(() => new Set(searching ? [] : foldedIds), [searching, foldedIds]);
  const rows = useMemo(() => (tree ? treeRows(sorted, shownIds, folded) : []), [tree, sorted, shownIds, folded]);
  /** Best rank in a group. An act without beats yet counts for itself. */
  const groupRank = useCallback((g: Group) => (g.items.length ? Math.min(...g.items.map((e) => focus.rank(e.id))) : g.value ? focus.rank(g.value) : 2), [focus]);
  const groups = useMemo(() => {
    const list = tree ? [] : groupEntities(shown, groupBy, context, !filtering);
    return focus.active ? list.map((g) => ({ g, rank: groupRank(g) })).sort((a, b) => a.rank - b.rank).map((x) => x.g) : list;
  }, [tree, shown, groupBy, context, filtering, focus, groupRank]);
  const inFocus = useMemo(() => (focus.active ? shown.filter((e) => focus.level(e.id) === 'in').length : 0), [shown, focus]);
  const closed = useMemo(() => new Set(closedGroups), [closedGroups]);
  // When nothing has a value to group by, one "none" heading over everything would only be in the way.
  const headed = !!groupBy && !(groups.length === 1 && !groups[0].value && groupBy !== 'branch');
  const groupKey = (g: Group) => `${groupBy}:${g.key}`;

  const facts = useMemo(() => {
    const keys = def.listDefaults?.facts;
    const list = keys ? keys.flatMap((k): FieldDef[] => { const f = fieldOf(def, k); return f ? [f] : []; }) : def.fields.filter((f) => f.card);
    return list.filter((f) => (tree || f.key !== groupBy) && !(tree && f.key === 'parent'));
  }, [def, groupBy, tree]);
  const columns = useMemo(() => columnsOf(state, def), [state, def]);
  const hideFields = useMemo(() => (groupBy ? [groupBy] : undefined), [groupBy]);

  // ── Order on screen, for ranges and "select all" ──
  const onScreen = tree ? rows.filter((r) => !r.context).map((r) => r.entity.id) : groups.filter((g) => !headed || !closed.has(groupKey(g))).flatMap((g) => g.items.map((e) => e.id));
  const picked = useMemo(() => shown.filter((e) => selection.has(e.id)), [shown, selection]);
  const clearSelection = useCallback(() => setSelection(new Set()), []);
  useEscape(picked.length > 0, clearSelection);

  const now = useLatest({ open, setOpen, onScreen, foldedIds, setFoldedIds, selection });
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
    links: (anchor, id, kind) => setLinks((l) => (l?.anchor === anchor ? null : { anchor, id, type: kind })),
    fold: (id) => now.current.setFoldedIds([...toggled(new Set(now.current.foldedIds), id)]),
    addInside: (id) => {
      setAdding(id);
      if (now.current.foldedIds.includes(id)) now.current.setFoldedIds(now.current.foldedIds.filter((x) => x !== id));
    },
  }), [now]);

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
    if (hidden) toast(`Added "${asString(e.name)}"`, { tone: 'ok', detail: 'The current filters hide it from this list.', action: { label: 'Open', run: () => openEntity(e.id) } });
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

  const flowing = type === 'beats' && layout === 'list' && state.sort.key === 'story' && !state.sort.desc;
  const nests = !!treeField(def);
  const types = useMemo(() => [type], [type]);
  const parentShown = facts.some((f) => f.key === 'parent');

  const row = (e: Entity, key: string, extra?: { depth: number; unfolded: boolean | undefined; context: boolean }): ReactNode => {
    const snippet = snippets.get(e.id);
    const parent = nests && !extra && !parentShown ? index.byId.get(asString(e.parent)) : undefined;
    return (
      <ListRow
        key={key} e={e} info={info.get(e.id)} facts={facts} open={open.has(e.id)} checked={selection.has(e.id)} act={act} words={words}
        snippetLabel={snippet?.label} snippet={snippet?.text} inside={parent && asString(parent.name)} {...extra}
        faded={focus.level(e.id) === 'out'} flow={flowing ? (story.topOf.get(e.id) === e.id ? 'beat' : 'moment') : undefined}
      />
    );
  };

  const cardGrid = (items: Entity[]): ReactNode => (
    <div className="grid-cards lst-cards">
      {items.map((e) => (
        <div key={e.id} className={cx('lst-card', focus.level(e.id) === 'out' && 'is-unfocused')} data-row={e.id}>
          <Check checked={selection.has(e.id)} name={asString(e.name) || e.id} onToggle={(range) => act.select(e.id, range)} />
          <EntityCard entity={e} hideFields={hideFields} />
          <EntityActions id={e.id} className="ent-quiet is-corner" />
        </div>
      ))}
    </div>
  );

  const groupItems = (g: Group): ReactNode => {
    if (layout !== 'cards') return focusRows(g.items, focus, (e) => row(e, e.id));
    const cut = focusCut(g.items, focus);
    return cut < 0 ? cardGrid(g.items) : <>{cardGrid(g.items.slice(0, cut))}<FocusSplit text={focus.rest} />{cardGrid(g.items.slice(cut))}</>;
  };
  /** The first group with nothing of the focus in it, when there are others before it. */
  const cutGroup = focus.active && headed ? groups.findIndex((g) => groupRank(g) === 2) : -1;

  const groupHead = (g: Group): ReactNode => {
    const key = groupKey(g);
    const isOpen = !closed.has(key);
    return (
      <div className="lst-grouphead">
        <button type="button" className="lst-fold" aria-expanded={isOpen} aria-label={isOpen ? 'Collapse group' : 'Expand group'} onClick={() => setClosedGroups([...toggled(closed, key)])}><Icon name="ChevronRight" size="sm" /></button>
        <GroupLabel group={g} groupBy={groupBy} def={def} />
        <span className="meta">{g.items.length}</span>
        <button type="button" className="lst-groupfill" tabIndex={-1} aria-hidden onClick={() => setClosedGroups([...toggled(closed, key)])} />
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
      const cutRow = focus.active && nested ? rows.findIndex((r) => r.depth === 0 && nested.best(r.entity.id) === 2) : -1;
      return (
        <div className="lst-surface">
          {rows.flatMap(({ entity: e, depth, open: unfolded, context: ghost }, i) => [
            i > 0 && i === cutRow && <FocusSplit key="-split" text={focus.rest} />,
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
            const cut = focusCut(g.items, focus);
            return (
            <tbody key={g.key}>
              {n > 0 && n === cutGroup && <tr><td colSpan={columns.length + 2} className="lst-splitcell"><FocusSplit text={focus.rest} /></td></tr>}
              {headed && <tr className="lst-grouprow"><td colSpan={columns.length + 2}>{groupHead(g)}</td></tr>}
              {!(headed && closed.has(groupKey(g))) && (
                <>
                  {g.items.map((e, i) => (
                    <Fragment key={e.id}>
                      {i === cut && <tr><td colSpan={columns.length + 2} className="lst-splitcell"><FocusSplit text={focus.rest} /></td></tr>}
                      <TableRow e={e} info={info.get(e.id)} columns={columns} checked={selection.has(e.id)} words={words} faded={focus.level(e.id) === 'out'} onSelect={act.select} onLinks={act.links} open={tableOpen.has(e.id)} onToggle={toggleInTable} />
                    </Fragment>
                  ))}
                  <tr><td colSpan={columns.length + 2} className="lst-addcell"><QuickAdd def={def} preset={presetFor(groupPreset(groupBy, g.value, def))} onAdded={onAdded} /></td></tr>
                </>
              )}
            </tbody>
            );
          })}
        </table>
      );
    }
    return (
      <div className={cx(layout === 'list' && 'lst-surface')}>
        {groups.map((g, n) => (
          <Fragment key={g.key}>
          {n > 0 && n === cutGroup && <FocusSplit text={focus.rest} />}
          <section className="lst-group">
            {headed && groupHead(g)}
            {!(headed && closed.has(groupKey(g))) && <>{groupItems(g)}<QuickAdd def={def} preset={presetFor(groupPreset(groupBy, g.value, def))} onAdded={onAdded} /></>}
          </section>
          </Fragment>
        ))}
      </div>
    );
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'Escape') { e.preventDefault(); if (search) setSearch(''); else e.currentTarget.blur(); }
  };

  const linkGroups = useMemo(() => {
    if (!links) return [];
    const live = connectedIds(links.id, index, branch);
    return connectionGroups(links.id, index)
      .filter((g) => !links.type || g.type === links.type)
      .map((g) => ({ ...g, items: g.items.filter((x) => live.has(x.id)) })).filter((g) => g.items.length);
  }, [links, index, branch]);
  const closeLinks = useCallback(() => setLinks(null), []);

  const beatIds = useMemo(() => (type !== 'beats' ? undefined : filtering ? shown.map((e) => e.id) : litBeats(focus)), [type, filtering, shown, focus]);

  return (
    <div className="view lst">
      <ViewHeader title={def.plural} icon={def.icon} hue={def.hue} actions={<NewButton type={type} preset={asked} />}>
        {views.length > 0 && <ViewTabs def={def} views={views} active={activeView?.id ?? null} changed={!!activeView && !sameJson(activeView.state, state)} current={state} onPick={pickView} onChange={setSavedViews} />}
        {total > 0 && (
          <Toolbar>
            <SearchInput ref={searchBox} value={search} onChange={setSearch} onKeyDown={onSearchKey} placeholder={`Search ${def.plural.toLowerCase()}`} />
            <AddFilter filters={state.filters} onChange={(filters) => update({ filters })} c={context} />
            <span className="meta">{filtering ? `${shown.length} of ${all.length}` : plural(all.length, 'entry', 'entries')}{total > all.length && `, ${total - all.length} in other branches`}{focus.active && ` · ${focus.tell(inFocus)}`}</span>
            <span className="spacer" />
            {expandable && shown.length > 0 && <Button size="sm" variant="ghost" icon={allOpen ? 'ChevronUp' : 'ChevronDown'} onClick={toggleAll}>{allOpen ? 'Collapse all' : 'Expand all'}</Button>}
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
      <div className={cx('view-body', picked.length > 0 && 'is-selecting')} ref={body}>
        {type === 'beats' && story.count > 0 && <div className="lst-story"><StorySpine size="md" highlight={beatIds} selected={sel} /></div>}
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
