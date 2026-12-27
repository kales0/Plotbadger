// Everything that happened, newest first, by day and by burst of work.

import { Fragment, memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import type { ActivityEntry, CollectionKey } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { AuthorBadge, EntityActions, EntityChip, ReviewDot, useFlash } from '../../entity/index.ts';
import { useNow } from '../../lib/hooks.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate, openEntity, setQuery } from '../../lib/router.ts';
import { fetchActivity, useBadger } from '../../lib/store.ts';
import { actorLabel, asString, asStrings, cx, errorText, fullDate, isAgent, matchScore, plural } from '../../lib/util.ts';
import { Button, Chip, EmptyState, IconButton, SearchInput, SegmentedControl, Spinner } from '../../ui/index.ts';
import { ChangeText, hasTextChange, Slide, TextLayoutToggle } from '../review/ChangeView.tsx';
import { labelOf } from '../review/fields.ts';
import { countOptions, FilterMenu } from '../review/FilterMenu.tsx';
import { WholeEntry } from '../review/WholeEntry.tsx';
import { restoreBefore, useHistory } from './history.ts';
import { burstRows, clock, groupLog, happened, lasted, mergeLog, rangeStart, tally, typeOf, verbOf, VERBS } from './log.ts';
import type { Burst, LogRow, Range, Verb } from './log.ts';

interface Filter { who: string[]; type: string[]; verb: string[]; range: Range }
const NO_FILTER: Filter = { who: [], type: [], verb: [], range: 'all' };
const RANGES: { value: Range; label: string }[] = [{ value: 'today', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: 'all', label: 'All' }];
const PAGE = 300;
/** Up to this many entries are named in the head of a burst; more are counted by collection. */
const NAMED = 4;

/** A burst with the rows it is shown as. */
interface Block extends Burst { rows: LogRow[] }

/** What was done, in one look wherever the feed says it: on a row and in the head of a burst. */
function VerbWord({ verb }: { verb: Verb }) {
  return <span className="af-verb" data-hue={VERBS.find((v) => v.value === verb)?.hue}>{verb}</span>;
}

/** Name of what was changed; a chip that opens it while it still exists. */
export function Subject({ a }: { a: ActivityEntry }) {
  const here = useBadger((s) => !!s.entities[a.id]);
  const type = typeOf(a);
  if (type === 'project') return <Chip hue="peach" icon="BookMarked" onClick={() => navigate('project')}>Project bible</Chip>;
  if (here) return <EntityChip id={a.id} />;
  const def = type ? COLLECTION_BY_KEY[type] : undefined;
  return <Chip outline hue={def?.hue} icon={def?.icon}>{asString(a.name) || a.id}</Chip>;
}

/** What a row changed. A row of several changes shows the entry before the first of them against the entry after the last. */
function Recorded({ row }: { row: LogRow }) {
  const { a, first } = row;
  const { entries, error, retry } = useHistory(a.id);
  const here = useBadger((s) => !!s.entities[a.id]);
  const last = entries?.find((x) => x.entryId === a.entryId);
  // Without the record of the first change, the last one is shown by itself.
  const from = (first === a ? undefined : entries?.find((x) => x.entryId === first.entryId)) ?? last;
  const several = !!from && from !== last;
  const h = last && from ? { before: from.before, after: last.after, fields: several ? (row.verb === 'changed' ? row.fields : undefined) : last.op === 'delete' ? undefined : last.fields } : undefined;
  const type = typeOf(a);
  if (error) return <p className="meta">Could not load this change: {error} <Button size="sm" variant="ghost" onClick={retry}>Try again</Button></p>;
  if (!entries) return <Spinner size="sm" />;
  // A page that never existed before cannot be restored to before.
  const canRestore = !!h && !!from && (!!h.before || (type !== 'project' && here));
  return (
    <>
      {h ? <ChangeText type={type} before={h.before} after={h.after} fields={h.fields} /> : <p className="faint">The content of this change was not recorded.</p>}
      <div className="row wrap gap-2">
        {canRestore && <Button size="sm" icon="Undo2" onClick={() => { void restoreBefore(from, h.before); }}>{h.before ? 'Restore to before this change' : 'Undo creating it'}</Button>}
        <Button size="sm" variant="ghost" icon="History" onClick={() => setQuery({ tab: 'history', id: a.id })}>All versions</Button>
        {here && <Button size="sm" variant="ghost" icon="Maximize2" onClick={() => openEntity(a.id)}>Open full view</Button>}
        <span className="spacer" />
        {h && hasTextChange(type, h.before, h.after, h.fields) && <TextLayoutToggle />}
      </div>
      {here && <WholeEntry id={a.id} />}
    </>
  );
}

const Row = memo(function Row({ row, open, showAuthor, onToggle }: { row: LogRow; open: boolean; showAuthor: boolean; onToggle: (key: string) => void }) {
  const { a, verb } = row;
  const flash = useFlash(a.id);
  const here = useBadger((s) => !!s.entities[a.id]);
  const type = typeOf(a);
  const fields = verb === 'changed' ? row.fields.map((f) => labelOf(type, f)).join(', ') : '';
  // The chevron is the real button; clicking elsewhere on the row is a mouse convenience.
  const onRow = (e: MouseEvent) => {
    if ((e.target as Element).closest('button, a') || window.getSelection()?.isCollapsed === false) return;
    onToggle(row.key);
  };
  return (
    <li className={cx('af-row', open && 'is-open', flash && 'flash')}>
      <div className="af-row-top" onClick={onRow}>
        <time className="meta af-time" dateTime={a.at} title={fullDate(a.at)}>{clock(a.at)}</time>
        {showAuthor && <AuthorBadge by={a.by} />}
        <VerbWord verb={verb} />
        <span className="af-subject"><Subject a={a} /><ReviewDot id={a.id} /></span>
        <span className="meta truncate grow" title={fields}>{fields}</span>
        {here && <EntityActions id={a.id} className="ent-quiet is-over" />}
        <IconButton size="sm" icon="ChevronRight" label={open ? 'Hide what changed' : 'Show what changed'} aria-expanded={open} className={cx('af-chevron', open && 'is-open')} onClick={() => onToggle(row.key)} />
      </div>
      <Slide open={open}><div className="af-body"><Recorded row={row} /></div></Slide>
    </li>
  );
});

const BurstBlock = memo(function BurstBlock({ burst, open, openRows, onToggle, onToggleRow }: {
  burst: Block; open: boolean; openRows: ReadonlySet<string>; onToggle: (key: string) => void; onToggleRow: (key: string) => void;
}) {
  const { entries, by, key } = burst;
  const single = burst.rows.length === 1;
  const rows = (
    <ul className="af-rows">
      {burst.rows.map((row) => <Row key={row.key} row={row} open={openRows.has(row.key)} showAuthor={single} onToggle={onToggleRow} />)}
    </ul>
  );
  const kinds = useMemo(() => {
    const ids = new Map<string, Set<string>>();
    for (const a of entries) { const t = typeOf(a) ?? '?'; ids.set(t, (ids.get(t) ?? new Set()).add(a.id)); }
    return [...ids].map(([type, set]) => ({ type, n: set.size })).sort((a, b) => b.n - a.n);
  }, [entries]);
  /** Each thing the burst touched, once, as the newest change names it. */
  const touched = useMemo(() => {
    const seen = new Map<string, ActivityEntry>();
    for (const a of entries) { const what = typeOf(a) === 'project' ? 'project' : a.id; if (!seen.has(what)) seen.set(what, a); }
    return [...seen.values()];
  }, [entries]);
  // The arrow is the real button; clicking elsewhere on the head is a mouse convenience, as on a row.
  const onHead = (e: MouseEvent) => {
    if ((e.target as Element).closest('button, a') || window.getSelection()?.isCollapsed === false) return;
    onToggle(key);
  };
  const time = lasted(entries);
  const { verbs, project } = tally(entries);
  // About one entry: what happened to it, in order. About several: how many of each.
  const said = touched.length === 1
    ? happened(burst.rows).map((verb, i) => <Fragment key={i}>{i > 0 && ', then '}<VerbWord verb={verb} /></Fragment>)
    : (
      <>
        {verbs.map(({ verb, n }, i) => <Fragment key={verb}>{i > 0 && ', '}<VerbWord verb={verb} /> {i === 0 ? plural(n, 'entry', 'entries') : n}</Fragment>)}
        {project && <>{verbs.length > 0 && ', '}<VerbWord verb="changed" /> the project bible</>}
      </>
    );
  return (
    <li className="af-burst">
      <span className="af-dot" data-hue={isAgent(by) ? 'teal' : 'lavender'} />
      {single ? rows : (
        <div className="af-group">
          <div className="af-group-head" onClick={onHead}>
            <time className="meta af-time" title={fullDate(entries[0].at)}>{clock(entries[0].at)}</time>
            <AuthorBadge by={by} />
            <span className="af-said">{said}</span>
            {time && <span className="meta">{time}</span>}
            <span className="row wrap gap-1 af-kinds">
              {/* A few entries are named here, so the burst can be read without opening it. */}
              {touched.length <= NAMED ? touched.map((a) => <Subject key={a.entryId} a={a} />) : kinds.map(({ type, n }) => {
                const def = type === 'project' ? { icon: 'BookMarked', hue: 'peach' as const, plural: 'Project bible' } : COLLECTION_BY_KEY[type as CollectionKey];
                return def && <Chip key={type} hue={def.hue} icon={def.icon} title={`${def.plural}: ${n}`}>{type === 'project' ? def.plural : `${def.plural} ${n}`}</Chip>;
              })}
            </span>
            <span className="spacer" />
            <IconButton size="sm" icon="ChevronRight" label={open ? 'Hide these changes' : 'Show these changes'} aria-expanded={open} className={cx('af-chevron', open && 'is-open')} onClick={() => onToggle(key)} />
          </div>
          <Slide open={open}>{rows}</Slide>
        </div>
      )}
    </li>
  );
});

const flip = (key: string) => (s: ReadonlySet<string>): ReadonlySet<string> => {
  const next = new Set(s);
  if (!next.delete(key)) next.add(key);
  return next;
};

export function Feed() {
  const live = useBadger((s) => s.activity);
  const entities = useBadger((s) => s.entities);
  const now = useNow();
  const [saved, setFilter] = usePref<Partial<Filter>>('activity.filter', NO_FILTER);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [limit, setLimit] = useState(PAGE);
  const [older, setOlder] = useState<{ list: ActivityEntry[]; limit: number }>({ list: [], limit: 0 });
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const [openBursts, setOpenBursts] = useState<ReadonlySet<string>>(new Set());
  const [openRows, setOpenRows] = useState<ReadonlySet<string>>(new Set());
  const scroller = useRef<HTMLDivElement>(null);
  const sentinel = useRef<HTMLDivElement>(null);

  const filter = useMemo<Filter>(() => ({
    who: asStrings(saved?.who), type: asStrings(saved?.type), verb: asStrings(saved?.verb), range: RANGES.find((r) => r.value === saved?.range)?.value ?? 'all',
  }), [saved]);

  useEffect(() => {
    let on = true;
    fetchActivity(limit).then(
      (list) => { if (on) { setOlder({ list: Array.isArray(list) ? list : [], limit }); setError(''); } },
      (e: unknown) => { if (on) setError(errorText(e)); },
    );
    return () => { on = false; };
  }, [limit, round]);

  const log = useMemo(() => mergeLog(live, older.list), [live, older]);
  // Midnight moves the start of the range; other ticks of the clock must not rebuild the list.
  const today = new Date(now).toDateString();
  const from = useMemo(() => rangeStart(filter.range, Date.parse(today)), [filter.range, today]);
  const shown = useMemo(() => {
    const q = query.trim();
    return log.filter((a) => a.at >= from
      && (!filter.who.length || filter.who.includes(a.by))
      && (!filter.type.length || filter.type.includes(typeOf(a) ?? ''))
      && (!filter.verb.length || filter.verb.includes(verbOf(a)))
      && (!q || matchScore(q, asString(a.name)) > 0 || matchScore(q, asString(entities[a.id]?.name)) > 0));
  }, [log, from, filter, query, entities]);
  const days = useMemo(() => groupLog(shown, Date.parse(today)).map((d) => ({ ...d, bursts: d.bursts.map((b): Block => ({ ...b, rows: burstRows(b.entries) })) })), [shown, today]);

  const loading = older.limit < limit && !error;
  const oldest = log[log.length - 1]?.at ?? '';
  const more = older.limit > 0 && older.list.length >= older.limit && (!from || oldest >= from);

  // Watched afresh after every page, so a filter that hides a whole page does not stop the loading.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more || loading || error) return;
    const watcher = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) setLimit(older.limit * 2); }, { root: scroller.current, rootMargin: '400px' });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [more, loading, error, older.limit]);

  const toggleBurst = useCallback((key: string) => setOpenBursts(flip(key)), []);
  const toggleRow = useCallback((id: string) => setOpenRows(flip(id)), []);

  const filtering = filter.who.length + filter.type.length + filter.verb.length > 0 || filter.range !== 'all' || !!search.trim();
  const clear = () => { setSearch(''); setFilter(NO_FILTER); };
  const groups = days.flatMap((d) => d.bursts).filter((b) => b.rows.length > 1);
  const anyOpen = groups.some((b) => openBursts.has(b.key));

  if (!log.length && older.limit > 0) return <EmptyState icon="Activity" hue="sky" title="No changes yet" />;
  return (
    <div className="view-body av-body" ref={scroller}>
      <div className="av-page">
        <div className="ui-toolbar av-tools">
          <SearchInput value={search} onChange={setSearch} placeholder="Search by entry name" />
          <SegmentedControl label="Period" value={filter.range} onChange={(range) => setFilter({ ...filter, range })} options={RANGES} />
          <FilterMenu label="Who" value={filter.who} onChange={(who) => setFilter({ ...filter, who })} options={countOptions(log.map((a) => a.by), (v) => ({ label: actorLabel(v), hue: isAgent(v) ? 'teal' : 'lavender' }))} />
          <FilterMenu label="Collection" value={filter.type} onChange={(type) => setFilter({ ...filter, type })}
            options={countOptions(log.flatMap((a) => typeOf(a) ?? []), (v) => { const d = COLLECTION_BY_KEY[v as CollectionKey]; return d ? { label: d.plural, hue: d.hue, icon: d.icon } : { label: 'Project bible', hue: 'peach', icon: 'BookMarked' }; })} />
          <FilterMenu label="Kind" value={filter.verb} onChange={(verb) => setFilter({ ...filter, verb })} options={countOptions(log.map(verbOf), (v) => VERBS.find((x) => x.value === v) ?? { label: v })} />
          {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
          <span className="spacer" />
          {groups.length > 0 && <Button size="sm" variant="ghost" onClick={() => { setOpenBursts(new Set(anyOpen ? [] : groups.map((b) => b.key))); if (anyOpen) setOpenRows(new Set()); }}>{anyOpen ? 'Collapse all' : 'Expand all'}</Button>}
        </div>
        {days.map((d) => (
          <section key={d.key} className="af-day">
            <h2 className="title af-day-head">{d.label}</h2>
            <ol className="af-line">
              {d.bursts.map((b) => <BurstBlock key={b.key} burst={b} open={openBursts.has(b.key)} openRows={openRows} onToggle={toggleBurst} onToggleRow={toggleRow} />)}
            </ol>
          </section>
        ))}
        {!shown.length && !loading && !more && !error && <EmptyState compact icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />}
        {error && <p className="meta">Could not load the log: {error} <Button size="sm" variant="ghost" onClick={() => setRound((n) => n + 1)}>Try again</Button></p>}
        <div ref={sentinel} className="af-more">{(loading || more) && !error && <Spinner size="sm" />}</div>
      </div>
    </div>
  );
}
