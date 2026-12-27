// The consistency report: every broken rule as a plain sentence. A row slides open into the entries
// involved, which can be read and corrected there.

import { Fragment, memo, useDeferredValue, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Entity, LoadProblem } from '../../../shared/types.ts';
import { COLLECTIONS, COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { ChangeChip, EntityActions, EntityChip, EntityTile, Slide } from '../../entity/index.ts';
import { useReviewing } from '../../lib/changes.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity, setQuery, useRoute } from '../../lib/router.ts';
import { patchEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings, copyText, cx } from '../../lib/util.ts';
import { FocusSplit } from '../../shell/FocusControl.tsx';
import { Button, Chip, EmptyState, Icon, IconButton, IconTile, SearchInput, SegmentedControl, Select, toast, Toggle, Toolbar, ViewHeader } from '../../ui/index.ts';
import { EntryRow, useOpenSet } from '../dashboard/inplace.tsx';
import { ruleRank, ruleTitle, SEVERITIES, severityOf, useHidden, useIssues } from './model.ts';
import type { Issue, Severity } from './model.ts';
import './ChecksView.css';

type GroupBy = 'rule' | 'entry' | 'collection';
const GROUPINGS: { value: GroupBy; label: string }[] = [
  { value: 'rule', label: 'Rule' }, { value: 'entry', label: 'Entry' }, { value: 'collection', label: 'Collection' },
];
const NONE: string[] = [];
const NO_KEYS: ReadonlySet<string> = new Set();
/** The line between the problems that involve a change still to review and the others: the words list pages use. */
const NOT_CHANGED = 'Not changed';
const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

function SeverityMark({ severity }: { severity: Severity }) {
  const s = severityOf(severity);
  return <span className="chk-mark" data-hue={s.hue} role="img" aria-label={s.one}><Icon name={s.icon} /></span>;
}

/** A fix is offered only where the rule leaves a single thing to do. */
function fixFor(issue: Issue, entity: Entity | undefined): { label: string; run: () => void } | undefined {
  if (issue.code !== 'item-unused' || !entity || entity.role === 'key') return undefined;
  const { id } = entity;
  const before = entity.role ?? null;
  return {
    label: 'Mark as flavor',
    run: () => {
      void patchEntity(id, { role: 'flavor' }).then(() => toast(`"${asString(entity.name) || id}" is now a flavor item`, {
        tone: 'ok', action: { label: 'Undo', run: () => { void patchEntity(id, { role: before }).catch(() => undefined); } },
      })).catch(() => undefined);
    },
  };
}

/** The entries an issue is about. The first is what usually needs changing, so it starts open. */
function Involved({ ids }: { ids: string[] }) {
  const entities = useBadger((s) => s.entities);
  const known = ids.filter((id) => entities[id]);
  const [open, setOpen] = useState<string[]>(() => known.slice(0, 1));
  return <ul className="chk-involved">{known.map((id) => <EntryRow key={id} id={id} open={open.includes(id)} onToggle={() => setOpen(flip(open, id))} />)}</ul>;
}

const IssueRow = memo(function IssueRow({ issue, open, showRule, ignored, hidden, faded, onToggle, onIgnore }: {
  issue: Issue; open: boolean; showRule: boolean; ignored: boolean; hidden: boolean;
  /** Below the line: none of its entries carries a change still to review. */
  faded: boolean;
  onToggle: (key: string) => void; onIgnore: (key: string) => void;
}) {
  const primary = useBadger((s) => s.entities[issue.ids[0]]);
  const fix = fixFor(issue, primary);
  const ids = [...new Set(issue.ids)];
  const toggle = () => onToggle(issue.key);
  return (
    <li className={cx('chk-item', hidden && 'is-hidden', faded && 'is-unfocused')}>
      <div className="chk-row">
        {primary
          ? <button type="button" className="inp-twist" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the entries involved`} onClick={toggle}><Icon name="ChevronRight" size="sm" /></button>
          : <span className="chk-gap" />}
        <SeverityMark severity={issue.severity} />
        <div className="chk-text">
          {primary ? <button type="button" className="chk-message" tabIndex={-1} onClick={toggle}>{issue.message}</button> : <p>{issue.message}</p>}
          <div className="row wrap gap-1">
            {showRule && <span className="meta chk-rule">{issue.title}</span>}
            {ids.map((id) => <Fragment key={id}><EntityChip id={id} /><ChangeChip id={id} /></Fragment>)}
            {ignored && <Chip outline icon="EyeOff">Ignored</Chip>}
          </div>
        </div>
        {primary && <EntityActions id={primary.id} className="ent-quiet is-over is-top" />}
        <div className="row gap-1 chk-actions">
          {fix && <Button size="sm" onClick={fix.run}>{fix.label}</Button>}
          {primary && <IconButton size="sm" icon="Maximize2" label="Open full view" onClick={() => openEntity(primary.id)} />}
          <IconButton size="sm" icon={ignored ? 'Eye' : 'EyeOff'} label={ignored ? 'Stop ignoring this one' : 'Ignore this one'} onClick={() => onIgnore(issue.key)} />
        </div>
      </div>
      <Slide open={open && !!primary}><Involved ids={ids} /></Slide>
    </li>
  );
});

function Files({ problems, dir }: { problems: LoadProblem[]; dir: string }) {
  return (
    <section>
      <header className="chk-head">
        <div className="chk-toggle"><SeverityMark severity="error" /><span className="title">Files that could not be read</span><span className="meta">{problems.length}</span></div>
      </header>
      <ul className="chk-list">
        {problems.map((p) => {
          const file = asString(p.file);
          return (
            <li key={file} className="chk-item chk-row">
              <SeverityMark severity="error" />
              <div className="chk-text"><p className="mono">{file}</p><p className="muted">{asString(p.message)}</p></div>
              <div className="row gap-1 chk-actions">
                <Button size="sm" variant="ghost" icon="Copy" onClick={() => {
                  void copyText(`${dir}\\${file.replace(/\//g, '\\')}`).then((ok) => toast(ok ? 'Path copied' : 'Could not copy the path', { tone: ok ? 'ok' : 'error', key: 'copy' }));
                }}>Copy path</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** `fresh`: how many of its issues, the first ones, involve a change still to review. */
interface Group { key: string; title: string; mark: ReactNode; issues: Issue[]; fresh: number; rule?: string }

const severityRank = (s: Severity): number => SEVERITIES.findIndex((x) => x.value === s);

/** `fresh` holds the keys of the issues that go first, in their group and with their group. Empty leaves the order alone. */
function groupIssues(issues: Issue[], by: GroupBy, byId: Map<string, Entity>, fresh: ReadonlySet<string>): Group[] {
  return freshFirst(sortedGroups(issues, by, byId), fresh);
}

function freshFirst(groups: Omit<Group, 'fresh'>[], fresh: ReadonlySet<string>): Group[] {
  if (!fresh.size) return groups.map((g) => ({ ...g, fresh: 0 }));
  const split = groups.map((g): Group => {
    const first = g.issues.filter((i) => fresh.has(i.key));
    return { ...g, issues: [...first, ...g.issues.filter((i) => !fresh.has(i.key))], fresh: first.length };
  });
  // Stable: on each side of the line the groups keep the order they had.
  return [...split.filter((g) => g.fresh > 0), ...split.filter((g) => g.fresh === 0)];
}

function sortedGroups(issues: Issue[], by: GroupBy, byId: Map<string, Entity>): Omit<Group, 'fresh'>[] {
  const map = new Map<string, Issue[]>();
  for (const i of issues) {
    const key = by === 'rule' ? i.code : by === 'entry' ? i.ids[0] : i.collection ?? '';
    const list = map.get(key);
    if (list) list.push(i); else map.set(key, [i]);
  }
  const groups = [...map].map(([key, list]): Omit<Group, 'fresh'> => {
    if (by === 'rule') return { key, title: ruleTitle(key), mark: <SeverityMark severity={list[0].severity} />, issues: list, rule: key };
    const def = COLLECTION_BY_KEY[(by === 'entry' ? list[0].collection : key) as CollectionKey];
    const title = by === 'entry' ? asString(byId.get(key)?.name) || key : def?.plural ?? 'Other';
    const entry = by === 'entry' ? byId.get(key) : undefined;
    return { key, title, mark: entry ? <EntityTile entity={entry} /> : <IconTile size="sm" icon={def?.icon ?? 'Circle'} hue={def?.hue} />, issues: list };
  });
  // Issues arrive worst first, so the first one tells how bad its group is.
  const rank = (g: { issues: Issue[] }) => severityRank(g.issues[0].severity);
  // What is broken comes before what is only worth a look, whatever order the rules were written in.
  if (by === 'rule') return groups.sort((a, b) => rank(a) - rank(b) || ruleRank(a.key) - ruleRank(b.key));
  const place = (key: string) => COLLECTIONS.findIndex((c) => c.key === key);
  if (by === 'collection') return groups.sort((a, b) => place(a.key) - place(b.key));
  // The entry with the worst problem leads.
  return groups.sort((a, b) => rank(a) - rank(b) || b.issues.length - a.issues.length || a.title.localeCompare(b.title));
}

export default function ChecksView() {
  const { issues, failed } = useIssues();
  const hidden = useHidden();
  const index = useIndex();
  const problems = useBadger((s) => s.problems);
  const dir = useBadger((s) => s.projectDir);
  const activeBranch = useBadger((s) => s.activeBranch);
  const reviewing = useReviewing();
  const review = useBadger((s) => s.review);
  const onlyRule: string | undefined = useRoute().query.rule;

  const [groupBy, setGroupBy] = usePref<GroupBy>('checks.group', 'rule');
  const [savedOff, setOff] = usePref<string[]>('checks.severitiesOff', NONE);
  const [branchOnly, setBranchOnly] = usePref('checks.branchOnly', true);
  const [collection, setCollection] = usePref('checks.collection', '');
  const closed = useOpenSet('checks.closed');
  const opened = useOpenSet('checks.open');
  const [search, setSearch] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const query = useDeferredValue(search);
  const off = useMemo(() => asStrings(savedOff), [savedOff]);

  const inScope = useMemo(() => issues.filter((i) => !branchOnly || i.visibleInBranch), [issues, branchOnly]);
  const offBranch = useMemo(() => issues.filter((i) => !i.visibleInBranch).length, [issues]);
  const hiddenCount = useMemo(() => inScope.filter(hidden.isHidden).length, [inScope, hidden]);

  const words = useMemo(() => query.toLowerCase().split(/\s+/).filter(Boolean), [query]);
  const matching = useMemo(() => inScope.filter((i) => {
    if (!showHidden && hidden.isHidden(i)) return false;
    if (onlyRule && i.code !== onlyRule) return false;
    if (collection && i.collection !== collection) return false;
    if (!words.length) return true;
    const text = `${i.title} ${i.message} ${i.ids.map((id) => `${id} ${asString(index.byId.get(id)?.name)}`).join(' ')}`.toLowerCase();
    return words.every((w) => text.includes(w));
  }), [inScope, showHidden, hidden, onlyRule, collection, words, index]);
  const files = useMemo(() => (onlyRule ? [] : problems.filter((p) => {
    const file = asString(p.file).replace(/\\/g, '/');
    if (collection && file.split('/')[0] !== collection) return false;
    const text = `${file} ${asString(p.message)}`.toLowerCase();
    return words.every((w) => text.includes(w));
  })), [problems, onlyRule, collection, words]);

  const counts = useMemo(() => {
    const n: Record<Severity, number> = { error: files.length, warn: 0, info: 0 };
    for (const i of matching) n[i.severity]++;
    return n;
  }, [matching, files]);
  const shown = useMemo(() => matching.filter((i) => !off.includes(i.severity)), [matching, off]);
  const shownFiles = off.includes('error') ? [] : files;
  // While the Changes switch is on: the problems that involve an entry with a change still to review, removed ones included.
  const fresh = useMemo(() => {
    if (!reviewing) return NO_KEYS;
    const keys = shown.filter((i) => i.ids.some((id) => Object.hasOwn(review, id) && !!review[id])).map((i) => i.key);
    return keys.length ? new Set(keys) : NO_KEYS;
  }, [reviewing, review, shown]);
  const groups = useMemo(() => groupIssues(shown, groupBy, index.byId, fresh), [shown, groupBy, index, fresh]);
  /** The first group with nothing changed in it, when there are others before it. */
  const cutGroup = fresh.size ? groups.findIndex((g) => g.fresh === 0) : -1;

  const collections = useMemo(() => {
    const present = new Set(inScope.map((i) => i.collection));
    return COLLECTIONS.filter((c) => present.has(c.key) || c.key === collection).map((c) => ({ value: c.key as string, label: c.plural }));
  }, [inScope, collection]);

  const filtering = !!search || !!collection || !!onlyRule || off.length > 0;
  const clear = () => { setSearch(''); setCollection(''); setOff([]); setQuery({ rule: null }); };
  const anyVisible = inScope.length - (showHidden ? 0 : hiddenCount) + problems.length > 0;
  const groupId = (g: Group) => `${groupBy}:${g.key}`;
  const allClosed = groups.length > 0 && groups.every((g) => closed.isOpen(groupId(g)));

  return (
    <div className="view">
      <ViewHeader title="Checks" icon="ShieldCheck" hue="mint">
        {(issues.length > 0 || problems.length > 0) && (
          <Toolbar className="chk-tools">
            <div className="row gap-1" role="group" aria-label="Show">
              {SEVERITIES.map((s) => {
                const on = !off.includes(s.value);
                return (
                  <button key={s.value} type="button" className={cx('chk-count', !on && 'is-off')} data-hue={s.hue} aria-pressed={on} onClick={() => setOff(flip(off, s.value))}>
                    <Icon name={s.icon} size="sm" /><span className="strong">{counts[s.value]}</span><span>{counts[s.value] === 1 ? s.one : s.many}</span>
                  </button>
                );
              })}
            </div>
            <SearchInput value={search} onChange={setSearch} placeholder="Search problems" />
            <Select label="Collection" value={collection} placeholder="All collections" onChange={setCollection} options={collections} />
            {onlyRule && <Chip hue="lavender" onRemove={() => setQuery({ rule: null })} removeLabel="Show every rule">{ruleTitle(onlyRule)}</Chip>}
            {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
            <span className="spacer" />
            {hiddenCount > 0 && <Toggle checked={showHidden} onChange={setShowHidden} label={`Show hidden (${hiddenCount})`} />}
            {activeBranch && <Toggle checked={branchOnly} onChange={setBranchOnly} label={`Active branch only${offBranch ? ` (${offBranch} elsewhere)` : ''}`} />}
            <span className="row gap-2"><span className="label">Group by</span><SegmentedControl label="Group by" options={GROUPINGS} value={groupBy} onChange={setGroupBy} /></span>
            {groups.length > 1 && <Button variant="ghost" size="sm" onClick={() => closed.setAll(allClosed ? [] : groups.map(groupId))}>{allClosed ? 'Expand all' : 'Collapse all'}</Button>}
          </Toolbar>
        )}
      </ViewHeader>
      <div className="view-body">
        <div className="chk-body">
          {failed && <p className="chk-failed" role="alert">The checks could not finish: {failed}</p>}
          {shownFiles.length > 0 && <Files problems={shownFiles} dir={dir} />}
          {groups.map((g, n) => {
            const id = groupId(g);
            const open = !closed.isOpen(id);
            const { rule } = g;
            const ruleOff = !!rule && hidden.ruleHidden(rule);
            return (
              <Fragment key={id}>
              {n > 0 && n === cutGroup && <FocusSplit text={NOT_CHANGED} />}
              <section>
                {/* A group with nothing changed in it is faded as a whole, heading included. */}
                <header className={cx('chk-head', fresh.size > 0 && g.fresh === 0 && 'is-unfocused')}>
                  <button type="button" className="chk-toggle" aria-expanded={open} onClick={() => closed.toggle(id)}>
                    <Icon name="ChevronRight" size="sm" className="chk-chevron" />
                    {g.mark}
                    <span className="title truncate">{g.title}</span>
                    <span className="meta">{g.issues.length}</span>
                    {ruleOff && <Chip outline icon="EyeOff">Hidden rule</Chip>}
                  </button>
                  {rule && <Button size="sm" variant="ghost" icon={ruleOff ? 'Eye' : 'EyeOff'} onClick={() => hidden.toggleRule(rule)}>{ruleOff ? 'Stop hiding this rule' : 'Hide this rule'}</Button>}
                </header>
                <Slide open={open}>
                  <ul className="chk-list">
                    {g.issues.flatMap((i, at) => [
                      at > 0 && at === g.fresh && <li key="-split" className="chk-item"><FocusSplit text={NOT_CHANGED} /></li>,
                      <IssueRow key={i.key} issue={i} open={opened.isOpen(i.key)} showRule={groupBy !== 'rule'} ignored={hidden.ignored(i.key)} hidden={hidden.isHidden(i)}
                        faded={fresh.size > 0 && !fresh.has(i.key)} onToggle={opened.toggle} onIgnore={hidden.toggleIgnored} />,
                    ])}
                  </ul>
                </Slide>
              </section>
              </Fragment>
            );
          })}
          {groups.length === 0 && shownFiles.length === 0 && !failed && (
            anyVisible && filtering
              ? <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />
              : <p className="chk-none"><Icon name="CircleCheck" className="chk-ok" />No problems found</p>
          )}
        </div>
      </div>
    </div>
  );
}
