// Changes made by agents that the author has not looked at yet: a list to read down, or a list with
// the selected change beside it.

import { Fragment, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { AuthorBadge, EntityActions, EntityChip, EntitySheet, FLASH_MS, Slide, useFlash } from '../../entity/index.ts';
import { useNow } from '../../lib/hooks.ts';
import { storyFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity, setQuery, useRoute } from '../../lib/router.ts';
import { acceptReview, revertReview, useBadger } from '../../lib/store.ts';
import { actorLabel, asString, asStrings, clamp, cx, fullDate, isAgent, plural, timeAgo } from '../../lib/util.ts';
import { Button, Chip, confirm, EmptyState, Icon, IconButton, SearchInput, SegmentedControl, Select, SplitPane, toast } from '../../ui/index.ts';
import { ChangeText, EntryText, hasTextChange, TextLayoutToggle } from './ChangeView.tsx';
import { countOptions, FilterMenu } from './FilterMenu.tsx';
import { collectionParts, digest, groupByStory, groupQueue } from './groups.ts';
import type { GroupBy } from './groups.ts';
import { KINDS } from './changed.ts';
import { buildQueue, matches } from './queue.ts';
import type { ChangeKind, QueueFilter, QueueItem } from './queue.ts';
import { WholeEntry } from './WholeEntry.tsx';

const kindOf = (kind: ChangeKind) => KINDS.find((k) => k.value === kind) ?? KINDS[1];
/** Above the content in both layouts. */
const SAID = ['name', 'review'];
const NO_FILTER: QueueFilter = { who: [], type: [], kind: [] };

// ───────────── actions ─────────────

const accept = (ids: string[]): void => {
  void acceptReview(ids).then(() => { if (ids.length > 1) toast(`Accepted ${ids.length} changes`, { tone: 'ok', key: 'review' }); }, () => undefined);
};

async function acceptAll(ids: string[], everything: boolean): Promise<void> {
  const yes = await confirm({
    title: everything ? 'Accept everything?' : `Accept all ${ids.length} shown?`,
    message: `${plural(ids.length, 'change')} will be marked as reviewed. Earlier versions stay in each entry's history.`,
    confirmLabel: `Accept ${ids.length}`,
  });
  if (yes) accept(ids);
}

/** The author edited the entry herself after the agent did. */
function editedSince(id: string): boolean {
  const { entities, review } = useBadger.getState();
  const e = entities[id];
  return !!e && !isAgent(e.updatedBy) && asString(e.updatedAt) > asString(review[id]?.at);
}

async function revert(item: QueueItem): Promise<void> {
  const used = useBadger.getState().index.in.get(item.id)?.length ?? 0;
  const yes = await confirm(item.kind === 'created'
    ? {
      title: 'Remove this new entry?',
      message: `"${item.name}" is moved to the project's trash folder.${used ? ` ${plural(used, 'connection')} to it from other entries will point at nothing.` : ''}`,
      confirmLabel: 'Remove', danger: true,
    }
    : item.kind === 'deleted'
      ? { title: 'Bring this entry back?', message: `"${item.name}" returns as it was before it was removed.`, confirmLabel: 'Bring back' }
      : {
        title: 'Put this entry back to how it was before these changes?',
        message: `"${item.name}" loses every change listed here.${editedSince(item.id) ? ' Your own edits since then are undone too.' : ''}`,
        confirmLabel: 'Put back', danger: true,
      });
  if (yes) await revertReview(item.id).catch(() => undefined);
}

async function revertMany(items: QueueItem[]): Promise<void> {
  if (items.length === 1) return revert(items[0]);
  const count = (kind: ChangeKind) => items.filter((x) => x.kind === kind).length;
  const mine = items.filter((x) => x.kind === 'updated' && editedSince(x.id)).length;
  const yes = await confirm({
    title: `Revert ${items.length} changes?`,
    message: (
      <ul className="rv-consequences">
        {count('updated') > 0 && <li>{plural(count('updated'), 'entry goes', 'entries go')} back to how {count('updated') === 1 ? 'it was' : 'they were'} before</li>}
        {count('created') > 0 && <li>{plural(count('created'), 'new entry is', 'new entries are')} moved to the trash folder</li>}
        {count('deleted') > 0 && <li>{plural(count('deleted'), 'removed entry comes', 'removed entries come')} back</li>}
        {mine > 0 && <li>Your own later edits to {plural(mine, 'entry', 'entries')} are undone too</li>}
      </ul>
    ),
    confirmLabel: `Revert ${items.length}`, danger: true,
  });
  if (!yes) return;
  let done = 0;
  // One at a time: the server takes a lock for each.
  for (const x of items) if (await revertReview(x.id).then(() => true, () => false)) done++;
  if (done) toast(`Reverted ${plural(done, 'change')}`, { tone: 'ok', key: 'review' });
}

// ───────────── one change ─────────────

/** What changed in one entry, written out. */
function Detail({ item }: { item: QueueItem }) {
  const mark = useBadger((s) => s.review[item.id]);
  const now = useBadger((s) => s.entities[item.id]);
  // The queue row disappears a moment after the mark does, while it slides shut.
  const kept = useRef(mark);
  if (mark) kept.current = mark;
  const shown = mark ?? kept.current;
  if (!shown) return null;
  if (shown.kind === 'created') return now ? <EntitySheet key={item.id} id={item.id} omit={SAID} /> : null;
  if (shown.kind === 'deleted') return shown.baseline ? <EntryText entity={shown.baseline} type={item.type} /> : <p className="faint">Its content was not recorded.</p>;
  return now ? <><ChangeText type={item.type} before={shown.baseline} after={now} fields={shown.fields} /><WholeEntry id={item.id} /></> : null;
}

function Actions({ item }: { item: QueueItem }) {
  return (
    <div className="row wrap gap-2">
      <Button variant="primary" icon="Check" onClick={() => accept([item.id])}>Accept</Button>
      <Button icon="Undo2" onClick={() => { void revert(item); }}>Revert</Button>
      {item.kind !== 'deleted' && <Button variant="ghost" icon="Maximize2" onClick={() => openEntity(item.id)}>Open full view</Button>}
    </div>
  );
}

interface RowProps extends QueueItem {
  current: boolean;
  ticked: boolean;
  expanded: boolean;
  /** Clicking the row opens it in place; otherwise the detail is shown beside the list. */
  inPlace: boolean;
  showAuthor: boolean;
  age: string;
  onPick: (id: string, e: MouseEvent) => void;
  onTick: (id: string, range: boolean) => void;
}

const Row = memo(function Row({ current, ticked, expanded, inPlace, showAuthor, age, onPick, onTick, ...item }: RowProps) {
  const { id, type, kind } = item;
  const def = type ? COLLECTION_BY_KEY[type] : undefined;
  const k = kindOf(kind);
  const flash = useFlash(id);
  return (
    <li className={cx('rv-row', current && 'is-current', ticked && 'is-ticked', flash && 'flash')} data-review-row={id}>
      <div className="rv-row-top">
        <input
          type="checkbox" className="rv-tick" checked={ticked} aria-label={`Select ${item.name}`}
          onChange={(e) => onTick(id, (e.nativeEvent as globalThis.MouseEvent).shiftKey === true)}
        />
        <button type="button" className="rv-row-main" aria-current={current || undefined} aria-expanded={inPlace ? expanded : undefined} onClick={(e) => onPick(id, e)}>
          <span className="rv-row-head">
            <span className="hue-ink" data-hue={def?.hue ?? 'slate'} title={def?.singular}><Icon name={def?.icon ?? 'Circle'} /></span>
            <span className="strong rv-row-name">{item.name}</span>
            <Chip hue={k.hue}>{k.label}</Chip>
            <span className="spacer" />
            {showAuthor && <AuthorBadge by={item.by} />}
            {age && <span className="meta rv-row-age" title={fullDate(item.at)}>{age}</span>}
            {inPlace && <Icon name="ChevronRight" size="sm" className={cx('rv-chevron', expanded && 'is-open')} />}
          </span>
          {item.gist && !expanded && <span className={cx('rv-gist muted', inPlace ? 'clamp-3' : 'clamp-2')}>{item.gist}</span>}
        </button>
        {kind !== 'deleted' && <EntityActions id={id} className={cx('ent-quiet is-over is-top', inPlace && 'is-before-chevron')} />}
        {inPlace && !expanded && (
          <span className="rv-row-quick">
            <IconButton size="sm" icon="Undo2" label="Revert" onClick={() => { void revert(item); }} />
            <IconButton size="sm" icon="Check" label="Accept" onClick={() => accept([id])} />
          </span>
        )}
      </div>
      {inPlace && (
        <Slide open={expanded}>
          <div className="rv-row-body"><Detail item={item} /><Actions item={item} /></div>
        </Slide>
      )}
    </li>
  );
});

function Beside({ item, at, total, onStep }: { item: QueueItem; at: number; total: number; onStep: (by: number) => void }) {
  const mark = useBadger((s) => s.review[item.id]);
  const now = useBadger((s) => s.entities[item.id]);
  const def = item.type ? COLLECTION_BY_KEY[item.type] : undefined;
  const text = item.kind === 'updated' && hasTextChange(item.type, mark?.baseline, now, asStrings(mark?.fields));
  return (
    <article className="rv-beside">
      <header className="rv-beside-head">
        <div className="row wrap gap-2">
          {item.kind === 'deleted' ? <Chip hue={def?.hue} icon={def?.icon} outline>{item.name}</Chip> : <EntityChip id={item.id} />}
          <span className="muted">{item.kind === 'created' ? 'added by' : item.kind === 'deleted' ? 'removed by' : 'changed by'}</span><AuthorBadge by={item.by} />
          <span className="meta">{fullDate(item.at)}</span>
          <span className="spacer" />
          <span className="meta">{at + 1} of {total}</span>
          <IconButton size="sm" icon="ChevronUp" label="Previous change" disabled={at <= 0} onClick={() => onStep(-1)} />
          <IconButton size="sm" icon="ChevronDown" label="Next change" disabled={at >= total - 1} onClick={() => onStep(1)} />
        </div>
        <div className="row wrap gap-2"><Actions item={item} /><span className="spacer" />{text && <TextLayoutToggle />}</div>
      </header>
      <Detail key={item.id} item={item} />
    </article>
  );
}

// ───────────── the tab ─────────────

const GROUPS: { value: GroupBy; label: string }[] = [
  { value: 'session', label: 'By session' }, { value: 'story', label: 'By story part' }, { value: 'agent', label: 'By agent' }, { value: 'collection', label: 'By collection' }, { value: 'time', label: 'By time' },
];

/**
 * A session another page sent her to (`?session=<key>`). While she stays on the page the list is by session,
 * unfiltered, with that session unfolded. None of it is saved: each part lasts until she changes that control herself.
 */
interface Visit { key: string; grouped: boolean; unfiltered: boolean; unfolded: boolean }
const arrive = (key: string): Visit => ({ key, grouped: true, unfiltered: true, unfolded: true });

/** The nearest element around this one that scrolls. */
function scrollerOf(el: Element): Element | null {
  for (let up = el.parentElement; up; up = up.parentElement) if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  return null;
}

const elsewhere = (t: EventTarget | null): boolean => t instanceof Element
  && !!t.closest('input:not([type="checkbox"]), textarea, select, [contenteditable="true"], [role="textbox"], [role="tablist"], [role="radiogroup"], .drawer');

export function ChangesTab() {
  const review = useBadger((s) => s.review);
  const entities = useBadger((s) => s.entities);
  const index = useBadger((s) => s.index);
  const branch = useBadger((s) => s.activeBranch);
  const now = useNow(30_000);
  const [layout, setLayout] = usePref<'list' | 'beside'>('review.layout', 'list');
  const asked = useRoute().query.session || '';
  const [visit, setVisit] = useState<Visit | null>(() => (asked ? arrive(asked) : null));
  /** The session still to be scrolled to, and how many times a link has led here: the same link may be followed twice. */
  const reveal = useRef(asked);
  const [arrivals, setArrivals] = useState(0);
  const [lit, setLit] = useState('');
  const [savedGroup, setGroupBy] = usePref<GroupBy>('review.group', 'session');
  const groupBy = visit?.grouped ? 'session' : GROUPS.find((g) => g.value === savedGroup)?.value ?? 'session';
  const [saved, setFilter] = usePref<Partial<QueueFilter>>('review.filter', NO_FILTER);
  const [savedClosed, setClosed] = usePref<string[]>('review.closed', []);
  const folded = useMemo(() => asStrings(savedClosed), [savedClosed]);
  // What is folded on screen: her saved choice, except for the session she was sent to.
  const pinned = visit?.unfolded ? `session:${visit.key}` : '';
  const closed = useMemo(() => (pinned ? folded.filter((x) => x !== pinned) : folded), [folded, pinned]);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [cur, setCur] = useState<string | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const root = useRef<HTMLDivElement>(null);
  const anchor = useRef<string | null>(null);
  const lastAt = useRef(0);
  const byKeyboard = useRef(false);

  const unfiltered = !!visit?.unfiltered;
  const filter = useMemo<QueueFilter>(() => (unfiltered ? NO_FILTER : { who: asStrings(saved?.who), type: asStrings(saved?.type), kind: asStrings(saved?.kind) }), [saved, unfiltered]);
  const queue = useMemo(() => buildQueue(review, entities as Record<string, Entity>), [review, entities]);
  const shown = useMemo(() => queue.filter((x) => matches(x, filter, query)), [queue, filter, query]);
  // Grouped before filtering, so that a search does not split a session or change what it is called.
  const allGroups = useMemo(() => (groupBy === 'story'
    ? groupByStory(queue, index, branch, (id) => review[id]?.baseline, (act) => storyFocus({ kind: 'act', id: act }, index, branch))
    : groupQueue(queue, groupBy, now, index)), [queue, groupBy, now, index, branch, review]);
  const groups = useMemo(() => {
    const keep = new Set(shown.map((x) => x.id));
    return allGroups.map((g) => ({ ...g, items: g.items.filter((x) => keep.has(x.id)) })).filter((g) => g.items.length > 0);
  }, [allGroups, shown]);
  const visible = useMemo(() => groups.filter((g) => !closed.includes(`${groupBy}:${g.key}`)).flatMap((g) => g.items), [groups, closed, groupBy]);

  // When the current change has been dealt with, the one that took its place becomes current.
  const found = visible.findIndex((x) => x.id === cur);
  const at = found >= 0 ? found : clamp(lastAt.current, 0, Math.max(0, visible.length - 1));
  const item: QueueItem | undefined = visible[at];
  const itemId = item?.id ?? null;
  useEffect(() => {
    if (found >= 0) lastAt.current = found;
    if (itemId === cur) return;
    if (itemId && cur && !review[cur] && open.has(cur)) setOpen((s) => new Set([...s].filter((id) => id !== cur)).add(itemId));
    setCur(itemId);
  }, [found, itemId, cur, review, open]);

  useEffect(() => {
    if (!byKeyboard.current || !itemId || document.activeElement?.matches('input:not([type="checkbox"]), textarea, select')) return;
    const row = root.current?.querySelector<HTMLElement>(`[data-review-row="${CSS.escape(itemId)}"]`);
    row?.querySelector<HTMLElement>('.rv-row-main')?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  }, [itemId]);

  // A tick belongs to one change. If the entry changes again later, it must not come back already ticked.
  useEffect(() => setTicked((s) => ([...s].every((id) => review[id]) ? s : new Set([...s].filter((id) => review[id])))), [review]);

  // A link to one session. The key leaves the address at once, so that the same link works a second time.
  useEffect(() => {
    if (!asked) return;
    setVisit(arrive(asked));
    setSearch('');
    reveal.current = asked;
    setArrivals((n) => n + 1);
    setQuery({ session: null });
  }, [asked]);

  // Once, when that session is on the page: its heading comes to the top, under the controls that stay there, and lights up.
  const arrived = !!visit?.grouped && groups.some((g) => g.key === visit.key);
  useEffect(() => {
    const key = reveal.current;
    if (!key || !arrived) return;
    reveal.current = '';
    const head = root.current?.querySelector(`[data-session="${CSS.escape(key)}"]`);
    const scroller = head && scrollerOf(head);
    if (!head || !scroller) return;
    const bar = root.current?.querySelector('.rv-controls');
    scroller.scrollTop += head.getBoundingClientRect().top - (bar ?? scroller).getBoundingClientRect()[bar ? 'bottom' : 'top'];
    setLit(key);
    // Its first change becomes the current one, so the arrow keys and the change beside the list start there.
    const first = groups.find((g) => g.key === key)?.items[0];
    if (first) setCur(first.id);
  }, [arrived, arrivals]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!lit) return;
    const t = setTimeout(() => setLit(''), FLASH_MS);
    return () => clearTimeout(t);
  }, [lit]);

  const picked = useMemo(() => shown.filter((x) => ticked.has(x.id)), [shown, ticked]);

  // Rows are memoised, so their handlers must keep the same identity.
  const live = useRef({ visible, ticked, cur: itemId });
  live.current = { visible, ticked, cur: itemId };

  const tickRange = useCallback((to: string) => {
    const ids = live.current.visible.map((x) => x.id);
    const from = ids.indexOf(anchor.current ?? live.current.cur ?? to);
    const end = ids.indexOf(to);
    if (end < 0) return;
    const [a, b] = from < 0 ? [end, end] : [Math.min(from, end), Math.max(from, end)];
    setTicked((s) => new Set([...s, ...ids.slice(a, b + 1)]));
  }, []);
  const onTick = useCallback((id: string, range: boolean) => {
    if (range) { tickRange(id); return; }
    anchor.current = id;
    setTicked((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; });
  }, [tickRange]);
  const toggleOpen = useCallback((id: string) => setOpen((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; }), []);
  const onPick = useCallback((id: string, e: MouseEvent) => {
    byKeyboard.current = false;
    if (e.shiftKey) { tickRange(id); return; }
    if (e.ctrlKey || e.metaKey) { onTick(id, false); return; }
    anchor.current = id;
    setCur(id);
    if (layout === 'list') toggleOpen(id);
  }, [tickRange, onTick, toggleOpen, layout]);

  const step = (by: number) => {
    const next = visible[clamp(at + by, 0, visible.length - 1)];
    if (next) setCur(next.id);
    return next;
  };

  const onKey = (e: KeyboardEvent) => {
    if (!e.key || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !item || elsewhere(e.target)) return;
    if (document.querySelector('.ui-overlay, .ui-popover, .ui-lightbox')) return;
    const target = e.target instanceof Element ? e.target : null;
    const onRow = !!target?.closest('.rv-row-main');
    // Enter and Space keep their normal meaning on every other button.
    const free = onRow || !target?.closest('button, a, input, [tabindex]');
    const key = e.key.toLowerCase();
    byKeyboard.current = true;
    if (key === 'arrowdown' || key === 'arrowup') {
      const from = item.id;
      const next = step(key === 'arrowdown' ? 1 : -1);
      if (e.shiftKey && next) { anchor.current ??= from; tickRange(next.id); } else anchor.current = next?.id ?? null;
    } else if (key === 'enter' && free && layout === 'list') toggleOpen(item.id);   // what a click on the row does
    else if (key === ' ' && free) onTick(item.id, false);
    else if (key === 'arrowright' && layout === 'list') { if (!open.has(item.id)) toggleOpen(item.id); }
    else if (key === 'arrowleft' && layout === 'list') { if (open.has(item.id)) toggleOpen(item.id); }
    else { byKeyboard.current = false; return; }
    e.preventDefault();
  };
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const on = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  if (!queue.length) return <EmptyState icon="Inbox" hue="mint" title="Nothing to review" />;

  const filtering = filter.who.length + filter.type.length + filter.kind.length > 0 || !!search.trim();
  // Her saved filter is not on show while she is at a session she was sent to, so clearing leaves it alone.
  const clear = () => { setSearch(''); if (!unfiltered) setFilter(NO_FILTER); };
  // A filter or grouping she picks herself is hers: it is saved, and that part of the visit is over.
  const pickFilter = (next: QueueFilter) => { if (visit) setVisit({ ...visit, unfiltered: false }); setFilter(next); };
  const pickGroup = (next: GroupBy) => { if (visit) setVisit({ ...visit, grouped: false }); reveal.current = ''; setGroupBy(next); };
  const inPlace = layout === 'list';
  const anyOpen = visible.some((x) => open.has(x.id));
  const setGroupClosed = (key: string) => {
    // Sessions come and go: forget the ones that are no longer there.
    const known = folded.filter((x) => !x.startsWith('session:') || groupBy !== 'session' || allGroups.some((g) => `session:${g.key}` === x));
    if (visit && key === pinned) {
      // Folding the session she was sent to: from here on it folds like any other.
      setVisit({ ...visit, unfolded: false });
      if (!known.includes(key)) setClosed([...known, key]);
      return;
    }
    setClosed(known.includes(key) ? known.filter((x) => x !== key) : [...known, key]);
  };
  const anyText = inPlace && visible.some((x) => open.has(x.id) && x.kind === 'updated');

  const controls = (
    <div className="rv-controls">
      <div className="ui-toolbar">
        <SearchInput value={search} onChange={setSearch} placeholder="Search changes" onKeyDown={(e: ReactKeyboardEvent<HTMLInputElement>) => { if (e.key === 'ArrowDown' && visible.length) { e.preventDefault(); byKeyboard.current = true; root.current?.querySelector<HTMLElement>('.rv-row.is-current .rv-row-main')?.focus(); } }} />
        <FilterMenu label="Agent" value={filter.who} onChange={(who) => pickFilter({ ...filter, who })} options={countOptions(queue.map((x) => x.by), (v) => ({ label: actorLabel(v), hue: 'teal' }))} />
        <FilterMenu label="Collection" value={filter.type} onChange={(type) => pickFilter({ ...filter, type })}
          options={countOptions(queue.flatMap((x) => x.type ?? []), (v) => { const d = COLLECTION_BY_KEY[v as CollectionKey]; return { label: d.plural, hue: d.hue, icon: d.icon }; })} />
        <FilterMenu label="Kind" value={filter.kind} onChange={(kind) => pickFilter({ ...filter, kind })} options={countOptions(queue.map((x) => x.kind), (v) => kindOf(v as ChangeKind))} />
        {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
        <span className="spacer" />
        {anyText && <TextLayoutToggle />}
        <Select size="sm" label="Group by" value={groupBy} onChange={(v) => pickGroup(v as GroupBy)} options={GROUPS} />
        {inPlace && <Button size="sm" variant="ghost" onClick={() => setOpen(new Set(anyOpen ? [] : visible.map((x) => x.id)))}>{anyOpen ? 'Collapse all' : 'Expand all'}</Button>}
        <SegmentedControl label="Layout" iconOnly value={layout} onChange={setLayout} options={[{ value: 'list', label: 'Read down the list', icon: 'Rows3' }, { value: 'beside', label: 'Change beside the list', icon: 'Columns2' }]} />
      </div>
      {shown.length > 0 && (
        <div className={cx('rv-bulk', picked.length > 0 && 'is-active')}>
          {picked.length > 0 ? (
            <>
              <Button size="sm" variant="primary" icon="Check" onClick={() => accept(picked.map((x) => x.id))}>Accept selected ({picked.length})</Button>
              <Button size="sm" icon="Undo2" onClick={() => { void revertMany(picked); }}>Revert selected ({picked.length})</Button>
              <Button size="sm" variant="ghost" onClick={() => setTicked(new Set())}>Clear selection</Button>
            </>
          ) : (
            <>
              <span className="meta">{filtering ? `${shown.length} of ${queue.length}` : plural(queue.length, 'change')}</span>
              <Button size="sm" variant="ghost" icon="Check" onClick={() => { void acceptAll(shown.map((x) => x.id), !filtering); }}>{filtering ? `Accept all shown (${shown.length})` : 'Accept everything'}</Button>
            </>
          )}
        </div>
      )}
    </div>
  );

  const list = shown.length === 0
    ? <EmptyState compact icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />
    : groups.map((g) => {
      const key = `${groupBy}:${g.key}`;
      const isOpen = !closed.includes(key);
      const on = g.items.filter((x) => ticked.has(x.id)).length;
      return (
        <section key={key} className="rv-group" data-session={groupBy === 'session' ? g.key : undefined}>
          <header className={cx('rv-group-head', groupBy === 'session' && lit === g.key && 'flash')}>
            <input
              type="checkbox" className="rv-tick" aria-label={`Select all: ${g.label}`} checked={on === g.items.length}
              ref={(el) => { if (el) el.indeterminate = on > 0 && on < g.items.length; }}
              onChange={() => setTicked((s) => { const next = new Set(s); for (const x of g.items) { if (on === g.items.length) next.delete(x.id); else next.add(x.id); } return next; })}
            />
            <button type="button" className="rv-group-toggle" aria-expanded={isOpen} onClick={() => setGroupClosed(key)}>
              <Icon name="ChevronRight" size="sm" className={cx('rv-chevron', isOpen && 'is-open')} />
              {groupBy === 'session' ? (
                // A session is read as what was done; who, when and the note they left stand under it.
                <span className="rv-group-text">
                  <span className="strong rv-group-name">{digest(g.items)}</span>
                  <span className="meta row wrap gap-1 rv-group-by">
                    {g.by && <AuthorBadge by={g.by} />}
                    <span title={fullDate(g.items.reduce((m, x) => (x.at > m ? x.at : m), ''))}>{timeAgo(g.items.reduce((m, x) => (x.at > m ? x.at : m), ''), now)}</span>
                    {g.items[0]?.task && <span>{g.items[0].task}</span>}
                  </span>
                </span>
              ) : (
                <span className="rv-group-text">
                  <span className="row wrap gap-2">
                    {g.type ? <Chip hue={COLLECTION_BY_KEY[g.type].hue} icon={COLLECTION_BY_KEY[g.type].icon}>{g.label}</Chip> : groupBy !== 'agent' && <span className="strong rv-group-name">{g.label}</span>}
                    {g.by && <AuthorBadge by={g.by} />}
                  </span>
                  <span className="meta">{digest(g.items)}</span>
                </span>
              )}
            </button>
            <span className="rv-group-actions">
              <Button size="sm" variant="ghost" icon="Check" aria-label={`Accept all: ${g.label}`} onClick={() => accept(g.items.map((x) => x.id))}>Accept all</Button>
              <Button size="sm" variant="ghost" icon="Undo2" aria-label={`Revert all: ${g.label}`} onClick={() => { void revertMany(g.items); }}>Revert all</Button>
            </span>
          </header>
          {/* A long session is read collection by collection; every other group is one list. */}
          {isOpen && (groupBy === 'session' ? collectionParts(g.items) : [{ label: '', items: g.items }]).map((part, n) => (
            <Fragment key={part.label ? `${n}:${part.label}` : 'all'}>
              {part.label && <h3 className="rv-part"><span className="label">{part.label}</span><span className="meta">{part.items.length}</span></h3>}
              <ul className="rv-list">
                {part.items.map((x) => (
                  <Row key={x.id} {...x} current={x.id === itemId} ticked={ticked.has(x.id)} expanded={inPlace && open.has(x.id)} inPlace={inPlace}
                    showAuthor={groupBy !== 'agent' && groupBy !== 'session'} age={groupBy === 'session' ? '' : timeAgo(x.at, now)} onPick={onPick} onTick={onTick} />
                ))}
              </ul>
            </Fragment>
          ))}
        </section>
      );
    });

  if (inPlace) return <div className="view-body rv-body" ref={root}><div className="rv-page">{controls}{list}</div></div>;
  return (
    <SplitPane side="left" prefKey="review" defaultWidth={28} min={20} max={48} panel={<div className="rv-panel" ref={root}>{controls}{list}</div>}>
      {item ? <Beside item={item} at={at} total={visible.length} onStep={step} /> : null}
    </SplitPane>
  );
}
