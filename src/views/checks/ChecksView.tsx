// The consistency report: every broken rule as a plain sentence. A row slides open into the entries
// involved, which can be read and corrected there.

import { memo, useDeferredValue, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Entity, LoadProblem } from '../../../shared/types.ts';
import { COLLECTIONS, COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { EntityActions, EntityChip, Slide } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity, setQuery, useRoute } from '../../lib/router.ts';
import { patchEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings, copyText, cx } from '../../lib/util.ts';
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

const IssueRow = memo(function IssueRow({ issue, open, showRule, ignored, hidden, onToggle, onIgnore }: {
  issue: Issue; open: boolean; showRule: boolean; ignored: boolean; hidden: boolean; onToggle: (key: string) => void; onIgnore: (key: string) => void;
}) {
  const primary = useBadger((s) => s.entities[issue.ids[0]]);
  const fix = fixFor(issue, primary);
  const ids = [...new Set(issue.ids)];
  const toggle = () => onToggle(issue.key);
  return (
    <li className={cx('chk-item', hidden && 'is-hidden')}>
      <div className="chk-row">
        {primary
          ? <button type="button" className="inp-twist" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} the entries involved`} onClick={toggle}><Icon name="ChevronRight" size="sm" /></button>
          : <span className="chk-gap" />}
        <SeverityMark severity={issue.severity} />
        <div className="chk-text">
          {primary ? <button type="button" className="chk-message" tabIndex={-1} onClick={toggle}>{issue.message}</button> : <p>{issue.message}</p>}
          <div className="row wrap gap-1">
            {showRule && <span className="meta chk-rule">{issue.title}</span>}
            {ids.map((id) => <EntityChip key={id} id={id} />)}
            {ignored && <Chip outline icon="EyeOff">Ignored</Chip>}
          </div>
        </div>
        {primary && <EntityActions id={primary.id} className="ent-quiet is-over is-top" />}
        <div className="row gap-1 chk-actions">
          {fix && <Button size="sm" onClick={fix.run}>{fix.label}</Button>}
          {primary && <IconButton size="sm" icon="PanelRight" label="Open in panel" onClick={() => openEntity(primary.id)} />}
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

interface Group { key: string; title: string; mark: ReactNode; issues: Issue[]; rule?: string }

function groupIssues(issues: Issue[], by: GroupBy, byId: Map<string, Entity>): Group[] {
  const map = new Map<string, Issue[]>();
  for (const i of issues) {
    const key = by === 'rule' ? i.code : by === 'entry' ? i.ids[0] : i.collection ?? '';
    const list = map.get(key);
    if (list) list.push(i); else map.set(key, [i]);
  }
  const groups = [...map].map(([key, list]): Group => {
    if (by === 'rule') return { key, title: ruleTitle(key), mark: <SeverityMark severity={list[0].severity} />, issues: list, rule: key };
    const def = COLLECTION_BY_KEY[(by === 'entry' ? list[0].collection : key) as CollectionKey];
    const title = by === 'entry' ? asString(byId.get(key)?.name) || key : def?.plural ?? 'Other';
    return { key, title, mark: <IconTile size="sm" icon={def?.icon ?? 'Circle'} hue={def?.hue} />, issues: list };
  });
  if (by === 'rule') return groups.sort((a, b) => ruleRank(a.key) - ruleRank(b.key));
  const place = (key: string) => COLLECTIONS.findIndex((c) => c.key === key);
  if (by === 'collection') return groups.sort((a, b) => place(a.key) - place(b.key));
  // Issues arrive worst first, so the entry with the worst problem leads.
  const rank = (g: Group) => SEVERITIES.findIndex((s) => s.value === g.issues[0].severity);
  return groups.sort((a, b) => rank(a) - rank(b) || b.issues.length - a.issues.length || a.title.localeCompare(b.title));
}

export default function ChecksView() {
  const { issues, failed } = useIssues();
  const hidden = useHidden();
  const index = useIndex();
  const problems = useBadger((s) => s.problems);
  const dir = useBadger((s) => s.projectDir);
  const activeBranch = useBadger((s) => s.activeBranch);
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
  const groups = useMemo(() => groupIssues(shown, groupBy, index.byId), [shown, groupBy, index]);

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
          <Toolbar>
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
          {groups.map((g) => {
            const id = groupId(g);
            const open = !closed.isOpen(id);
            const { rule } = g;
            const ruleOff = !!rule && hidden.ruleHidden(rule);
            return (
              <section key={id}>
                <header className="chk-head">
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
                    {g.issues.map((i) => (
                      <IssueRow key={i.key} issue={i} open={opened.isOpen(i.key)} showRule={groupBy !== 'rule'} ignored={hidden.ignored(i.key)} hidden={hidden.isHidden(i)}
                        onToggle={opened.toggle} onIgnore={hidden.toggleIgnored} />
                    ))}
                  </ul>
                </Slide>
              </section>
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
