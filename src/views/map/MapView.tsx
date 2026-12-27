// The places of the game: a readable tree, a picture of how they connect, and which beats each one is part of.

import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import { useRemPx } from '../../canvas/index.ts';
import { createAndOpen, quickCreate, useFieldOptions } from '../../entity/index.ts';
import { focusTree, useViewFocus } from '../../lib/focus.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { setQuery, useRoute } from '../../lib/router.ts';
import { byName, isVisible, useCollection, useIndex, useBadger } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, plural } from '../../lib/util.ts';
import { Button, EmptyState, SearchInput, SegmentedControl, Select, Toolbar, ViewHeader } from '../../ui/index.ts';
import { nameOf, usePlaythrough } from '../walkthrough/data.ts';
import { ExpandAll, FilterMenu, useOpenSet } from '../walkthrough/Entry.tsx';
import { AccessMatrix } from './AccessMatrix.tsx';
import { BUILD, KIND, PlaceDock, PlacePanel } from './PlaceBody.tsx';
import { PlacesDiagram } from './PlacesDiagram.tsx';
import { PlaceTree } from './PlaceTree.tsx';
import { buildTree, contentsOf, flatten, inside, NOTHING, REACHES, reachOf, waysOf } from './places.ts';
import type { Reach } from './places.ts';
import './MapView.css';

type Tab = 'places' | 'diagram' | 'access';
const KEYS = ['kind', 'build', 'status', 'reach', 'act', 'who', 'has'] as const;
type Filters = Record<(typeof KEYS)[number], string[]>;
const NONE: Partial<Filters> = {};
const NO_IDS: string[] = [];

const REACH: { value: Reach; label: string; hue: 'mint' | 'coral' | 'slate' }[] = [
  { value: 'in', label: 'In a beat', hue: 'mint' }, { value: 'locked', label: 'Locked in every beat it is in', hue: 'coral' }, { value: 'none', label: 'Unassigned', hue: 'slate' },
];
const HAS = [
  { value: 'people', label: 'People', hue: 'peach' as const }, { value: 'dialogues', label: 'Conversations', hue: 'teal' as const }, { value: 'items', label: 'Items', hue: 'butter' as const },
  { value: 'clues', label: 'Clues', hue: 'coral' as const }, { value: 'puzzles', label: 'Puzzles', hue: 'sky' as const }, { value: 'cinematics', label: 'Cinematics', hue: 'teal' as const }, { value: 'interactables', label: 'Interactables', hue: 'teal' as const }, { value: 'hotspots', label: 'Small things', hue: 'mint' as const },
  { value: 'beats', label: 'Beats', hue: 'lavender' as const }, { value: 'nothing', label: 'Nothing yet', hue: 'slate' as const },
];
const SORTS = [
  { value: 'name', label: 'By name' }, { value: 'story', label: 'By first use in the story' }, { value: 'recent', label: 'Recently changed first' },
  { value: 'kind', label: 'By kind' }, { value: 'build', label: 'Furthest built first' }, { value: 'full', label: 'Most in it first' },
];
const TABS = [
  { value: 'places' as const, label: 'List', icon: 'ListTree' }, { value: 'diagram' as const, label: 'Diagram', icon: 'Waypoints' },
  { value: 'access' as const, label: 'By beat', icon: 'Table2' },
];

/** From this width on, the Places tab has room for the diagram beside the list. Rem. */
const BOTH = 110;

/** Whether an element is at least so many rem wide, kept up to date as the window and the text size change. */
function useWide(el: HTMLElement | null, rem: number): boolean {
  const px = useRemPx();
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!el) return;
    const fit = () => setWide(el.clientWidth >= rem * px);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [el, rem, px]);
  return wide;
}

/** Whether an element is taller than it is wide. */
function useTaller(el: HTMLElement | null): boolean {
  const [taller, setTaller] = useState(false);
  useEffect(() => {
    if (!el) return;
    const fit = () => setTaller(el.clientHeight > el.clientWidth);
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return taller;
}

export default function MapView() {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const play = usePlaythrough();
  const all = useCollection('locations');
  const places = useMemo(() => all.filter((p) => p.status !== 'cut'), [all]);
  const { query, slug } = useRoute();
  const allKinds = useFieldOptions(KIND);

  const [savedTab, setTab] = usePref<Tab>('map.tab', 'places');
  const tab: Tab = TABS.some((t) => t.value === savedTab) ? savedTab : 'places';
  const [saved, setSaved] = usePref<Partial<Filters>>('map.filters', NONE);
  const [sort, setSort] = usePref<string>('map.sort', 'name');
  const [search, setSearch] = useState('');
  const text = useDeferredValue(search).trim().toLowerCase();
  // A choice of the earlier "Reachable" filter matches nothing any more, so it is dropped.
  const filters = useMemo(() => Object.fromEntries(KEYS.map((k) => [k, asStrings(saved?.[k]).filter((v) => k !== 'reach' || (REACHES as string[]).includes(v))])) as Filters, [saved]);
  const open = useOpenSet('map.open');
  const folded = useOpenSet('map.folded');
  const [page, setPage] = useState<HTMLDivElement | null>(null);
  const both = useWide(page, BOTH);
  const [pane, setPane] = useState<HTMLDivElement | null>(null);
  const stack = useTaller(pane);
  /** The place last clicked in the diagram beside the list. A new object each time, so the same place can be shown again. */
  const [shown, setShown] = useState<{ id: string } | null>(null);

  // isVisible follows the active branch, which is why it is listed as a dependency.
  const contents = useMemo(() => contentsOf(index, play, places, isVisible), [index, play, places, activeBranch]);
  const ways = useMemo(() => waysOf(places), [places]);

  const compare = useMemo(() => {
    const step = new Map(play.beats.map((s) => [s.beat.id, s.index]));
    const has = (e: Entity) => contents.get(e.id) ?? NOTHING;
    const first = (e: Entity) => Math.min(1e9, ...has(e).beats.map((b) => step.get(b) ?? 1e9));
    const size = (e: Entity) => Object.values(has(e)).reduce<number>((n, x) => n + (Array.isArray(x) ? x.length : Number(x)), 0);
    const place = (options: { value: string }[] | undefined, v: unknown) => options?.findIndex((o) => o.value === v) ?? -1;
    const by: Record<string, (a: Entity, b: Entity) => number> = {
      story: (a, b) => first(a) - first(b),
      recent: (a, b) => asString(b.updatedAt).localeCompare(asString(a.updatedAt)),
      kind: (a, b) => (place(allKinds, a.kind) + 1 || 1e6) - (place(allKinds, b.kind) + 1 || 1e6),
      build: (a, b) => place(BUILD.options, b.buildStatus) - place(BUILD.options, a.buildStatus),
      full: (a, b) => size(b) - size(a),
    };
    return (a: Entity, b: Entity) => by[sort]?.(a, b) || byName(a, b);
  }, [play, contents, sort, allKinds]);

  // The picture is laid out by name so that it does not jump when the sort order changes.
  const steadyTree = useMemo(() => buildTree(places, byName), [places]);
  const focus = useViewFocus();
  /** How close a place, or anything inside it, is to the focus: 0 in it, 2 not at all. */
  const { best: focusRank } = useMemo(() => focusTree(places, focus, (p) => steadyTree.parent.get(p.id) ?? ''), [places, focus, steadyTree]);
  // Only the tree puts what is in focus first; the grid keeps the order she chose.
  const order = useMemo(() => (tab === 'places' ? (a: Entity, b: Entity) => focusRank(a.id) - focusRank(b.id) || compare(a, b) : compare), [tab, focusRank, compare]);
  const fullTree = useMemo(() => buildTree(places, order), [places, order]);

  const filtering = !!text || KEYS.some((k) => filters[k].length > 0);
  const matches = useMemo(() => {
    const actOf = new Map(play.beats.map((s) => [s.beat.id, s.act ?? '']));
    const any = (list: string[], test: (v: string) => boolean) => !list.length || list.some(test);
    return new Set(places.filter((p) => {
      const c = contents.get(p.id) ?? NOTHING;
      const full = (key: string): boolean => {
        const x = (c as unknown as Record<string, string[] | number | undefined>)[key];
        return Array.isArray(x) ? x.length > 0 : !!x;
      };
      return any(filters.kind, (v) => p.kind === v)
        && any(filters.build, (v) => p.buildStatus === v)
        && any(filters.status, (v) => (asString(p.status) || 'seed') === v)
        && any(filters.reach, (v) => reachOf(p.id, play) === v)
        && any(filters.act, (v) => c.beats.some((b) => actOf.get(b) === v))
        && any(filters.who, (v) => c.people.includes(v))
        && any(filters.has, (v) => (v === 'nothing' ? !Object.keys(c).some(full) : full(v)))
        && (!text || [p.name, p.summary, p.atmosphere, p.tier, p.body, ...asRows(p.hotspots).map((h) => h.name)].some((v) => asString(v).toLowerCase().includes(text)));
    }).map((p) => p.id));
  }, [places, contents, play, filters, text]);

  // A matching place keeps the places around it on the page, dimmed.
  const dim = useMemo(() => new Set(filtering ? places.map((p) => p.id).filter((id) => !matches.has(id)) : []), [places, matches, filtering]);
  const tree = useMemo(() => (filtering ? buildTree(places.filter((p) => inside(fullTree, p.id).some((x) => matches.has(x))), order) : fullTree), [filtering, fullTree, places, matches, order]);
  const rows = useMemo(() => flatten(tree), [tree]);
  const holds = useCallback((id: string) => fullTree.kids.has(id), [fullTree]);

  // The place picked on the diagram or the grid is kept here. In the address, `place` means something else:
  // a link to a place, which is shown on the Places tab (further down).
  const [picked, setPicked] = useState<string>();
  const selected = tab !== 'places' && picked && contents.has(picked) ? picked : undefined;
  // Picking the open place again closes it, like a row of the Places tab.
  const select = useCallback((id: string) => setPicked((cur) => (cur === id ? undefined : id)), []);
  const close = useCallback(() => setPicked(undefined), []);
  useEscape(!!selected, close);
  /** Everything about a place, for where it was picked: under its row of the grid, or under the diagram. */
  const panel = (id: string) => <PlacePanel key={id} id={id} play={play} contents={contents.get(id)} kids={fullTree.kids.get(id) ?? NO_IDS} ways={ways} onClose={close} />;

  // The beats the grid shows that are set nowhere: the player cannot be anywhere in them.
  const bare = useMemo(
    () => play.beats.filter((s) => !s.places.length && (!filters.act.length || filters.act.includes(s.act ?? ''))).map((s) => s.beat.id),
    [play, filters],
  );
  /** Counts the clicks on that number, so the grid can show those beats each time. */
  const [pointBare, setPointBare] = useState(0);

  // A click in the diagram beside the list opens the row of that place, and unfolds what it is inside of.
  const showRow = (id: string) => {
    const around: string[] = [];
    for (let up = fullTree.parent.get(id); up && !around.includes(up); up = fullTree.parent.get(up)) around.push(up);
    if (around.some(folded.has)) folded.remove(around);
    if (!open.has(id)) open.add([id]);
    setShown({ id });
  };
  // Once the rows above it have slid open.
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => page?.querySelector(`.map-row[data-place="${CSS.escape(shown.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 220);
    return () => clearTimeout(timer);
  }, [shown, page]);

  const update = (key: (typeof KEYS)[number]) => (value: string[]) => setSaved({ ...filters, [key]: value });
  const clear = () => { setSearch(''); setSaved(NONE); };

  // A link to a place (from search, or "Show on its page") opens its row on the Places tab. The address then lets
  // go of the place, so that the same link works a second time.
  const linked = query.place;
  // Arriving from another project, the places still on hand for a moment are that project's: wait for this one's.
  const storeSlug = useBadger((st) => st.slug);
  const storeReady = useBadger((st) => st.ready);
  const loaded = storeReady && storeSlug === slug && places.length > 0;
  useEffect(() => {
    if (!linked || !loaded) return;
    setQuery({ place: null });
    if (!contents.has(linked)) return;
    if (tab !== 'places') setTab('places');
    // A search or a filter that hides the place would leave nothing to show.
    if (!rows.some((r) => r.id === linked)) clear();
    showRow(linked);
  }, [linked, loaded]);   // eslint-disable-line react-hooks/exhaustive-deps
  const acts = useMemo(() => [...new Set(play.beats.map((s) => s.act ?? ''))].map((id) => ({ value: id, label: id ? nameOf(index, id) : 'No act' })), [play, index]);
  const people = useMemo(() => [...new Set([...contents.values()].flatMap((c) => c.people))].map((id) => ({ value: id, label: nameOf(index, id), hue: 'peach' as const })).sort((a, b) => a.label.localeCompare(b.label)), [contents, index]);
  const kinds = allKinds.filter((o) => places.some((p) => p.kind === o.value));
  const add = () => { void quickCreate('locations').then((e) => { if (!e) return; if (tab === 'places') open.add([e.id]); else select(e.id); }); };
  const nothing = <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />;

  return (
    <div className="view" ref={setPage}>
      <ViewHeader title="Places" icon="MapPin" hue="mint" actions={places.length > 0 ? <Button variant="primary" icon="Plus" onClick={add}>Add place</Button> : undefined}>
        {places.length > 0 && (
          <>
            <Toolbar>
              <SegmentedControl label="Show" options={TABS} value={tab} onChange={setTab} />
              <SearchInput value={search} onChange={setSearch} placeholder="Search places" />
              <span className="spacer" />
              {tab === 'access' && bare.length > 0 && <button type="button" className="map-bare meta" onClick={() => setPointBare((n) => n + 1)}>{plural(bare.length, 'beat')} without a place</button>}
              <span className="meta">{filtering ? `${matches.size} of ${places.length}` : plural(places.length, 'place')}</span>
              {tab === 'places' && <ExpandAll keys={rows.map((r) => r.id)} open={open} />}
              {tab !== 'diagram' && <Select size="sm" label="Sort" value={sort} onChange={setSort} options={SORTS} />}
            </Toolbar>
            <Toolbar>
              <FilterMenu label="Kind" options={kinds} value={filters.kind} onChange={update('kind')} />
              <FilterMenu label="Build status" options={BUILD.options ?? []} value={filters.build} onChange={update('build')} />
              <FilterMenu label="Status" options={MATURITY} value={filters.status} onChange={update('status')} />
              <FilterMenu label="In the story" options={REACH} value={filters.reach} onChange={update('reach')} />
              <FilterMenu label="Act" options={acts} value={filters.act} onChange={update('act')} />
              <FilterMenu label="Who is here" options={people} value={filters.who} onChange={update('who')} />
              <FilterMenu label="What is here" options={HAS} value={filters.has} onChange={update('has')} />
              {filtering && <Button size="sm" variant="ghost" icon="X" onClick={clear}>Clear</Button>}
            </Toolbar>
          </>
        )}
      </ViewHeader>
      {!places.length ? (
        <div className="view-body"><EmptyState icon="MapPin" hue="mint" title="No places yet" actions={<Button variant="primary" icon="Plus" onClick={add}>Add the first place</Button>} /></div>
      ) : tab === 'places' ? (
        <div className={cx('map-both', both && 'is-both')}>
          <div className="view-body">{rows.length ? <PlaceTree tree={tree} play={play} contents={contents} ways={ways} open={open} folded={folded} dim={dim} focusRank={focusRank} focusRest={focus.rest} /> : nothing}</div>
          {both && <div className="map-main map-both-pic" ref={setPane}><PlacesDiagram beside stack={stack} tree={steadyTree} contents={contents} ways={ways} dim={dim} focusRank={focusRank} selected={shown?.id} onSelect={showRow} /></div>}
        </div>
      ) : tab === 'diagram' ? (
        <div className="map-stage">
          <div className="map-main"><PlacesDiagram tree={steadyTree} contents={contents} ways={ways} dim={dim} focusRank={focusRank} selected={selected} onSelect={select} /></div>
          <PlaceDock id={selected}>{panel}</PlaceDock>
        </div>
      ) : (
        <div className="map-main">
          {!play.beats.length ? <EmptyState icon="Workflow" hue="lavender" title="No beats yet" actions={<Button icon="Plus" onClick={() => { void createAndOpen('beats'); }}>Add the first beat</Button>} />
            : rows.length ? <AccessMatrix rows={rows} holds={holds} dim={dim} play={play} acts={filters.act.length ? filters.act : NO_IDS} selected={selected} opened={selected ? panel(selected) : undefined} onSelect={select} pointBare={pointBare} />
              : nothing}
        </div>
      )}
    </div>
  );
}
