// Alternative versions of the story: where they split, how they differ, and picking one.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { Branch, CollectionKey } from '../../../shared/types.ts';
import { COLLECTION_KEYS } from '../../../shared/schema.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate } from '../../lib/router.ts';
import { setActiveBranch, useIndex, useBadger } from '../../lib/store.ts';
import { cx, plural } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { Button, confirm, EmptyState, Icon, Section, toast, ViewHeader } from '../../ui/index.ts';
import { BranchColumn } from './BranchColumn.tsx';
import type { ColumnActions } from './BranchColumn.tsx';
import { BranchTree } from './BranchTree.tsx';
import { DiffMatrix } from './DiffMatrix.tsx';
import { branchesInOrder, changeState, contentsOf, hueOf, mergeIntoShared, nounFor, parentBranch, stateOf, storyOf, taggedWith } from './model.ts';
import { NewBranch } from './NewBranch.tsx';
import './BranchesView.css';

const TYPES: CollectionKey[] = ['branches'];
const NO_CHOICE: Record<string, boolean> = {};

export default function BranchesView() {
  const index = useIndex();
  const viewing = useBadger((s) => s.activeBranch);
  const branches = useMemo(() => branchesInOrder(index), [index]);
  const contents = useMemo(() => contentsOf(index), [index]);
  /** Which columns she switched on or off by hand; the rest follow their state. */
  const [choice, setChoice] = usePref<Record<string, boolean>>('branches.shown', NO_CHOICE);
  const [selected, setSelected] = useState<string | null>(null);
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set());
  /** null = closed, '' = from the shared story, otherwise the branch to fork. */
  const [creating, setCreating] = useState<string | null>(null);
  const columns = useRef<HTMLDivElement>(null);

  const isShown = (b: Branch) => branches.length === 1 || (choice[b.id] ?? stateOf(b) !== 'rejected');
  const shown = branches.filter(isShown);
  const single = shown.length === 1;

  const latest = useRef({ index, branches, choice });
  latest.current = { index, branches, choice };

  const select = useCallback((id: string) => {
    setSelected(id);
    const b = latest.current.branches.find((x) => x.id === id);
    const now = latest.current.choice;
    if (b && !(now[id] ?? stateOf(b) !== 'rejected')) setChoice({ ...now, [id]: true });
    // After a hidden or brand-new column has been drawn.
    window.setTimeout(() => columns.current?.querySelector(`[data-branch="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' }), 80);
  }, [setChoice]);

  const toggle = useCallback((id: string) => setOpenIds((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; }), []);

  const merge = useCallback(async (b: Branch) => {
    const ix = latest.current.index;
    const entries = taggedWith(b.id, ix);
    if (!entries.length) { toast('Everything in this version is already shared', { icon: 'GitMerge' }); return; }
    const counts = COLLECTION_KEYS.map((type) => ({ type, n: entries.filter((e) => e.type === type).length })).filter((c) => c.n);
    const alsoElsewhere = entries.filter((e) => (e.branches ?? []).length > 1).length;
    const parent = parentBranch(b, ix);
    const inherited = parent ? taggedWith(parent.id, ix).filter((e) => !(e.branches ?? []).includes(b.id)).length : 0;
    const yes = await confirm({
      title: `Merge "${b.name}" into the shared story?`,
      confirmLabel: `Merge ${plural(entries.length, 'entry', 'entries')}`,
      message: (
        <div className="stack gap-2">
          <p>{plural(entries.length, 'entry', 'entries')} will become part of every version: {counts.map((c) => nounFor(c.type, c.n)).join(', ')}.</p>
          {alsoElsewhere > 0 && <p>{plural(alsoElsewhere, 'of these also belongs', 'of these also belong')} to other branches and will be shared as well.</p>}
          {parent && inherited > 0 && <p>{plural(inherited, 'entry', 'entries')} it inherits from "{parent.name}" will stay in that branch.</p>}
          <p>Nothing is deleted.</p>
        </div>
      ),
    });
    if (yes) await mergeIntoShared(b, entries);
  }, []);

  const actions = useMemo<ColumnActions>(() => ({
    view: (id) => {
      setActiveBranch(id);
      const name = latest.current.branches.find((b) => b.id === id)?.name;
      toast(id ? `Showing the story as "${name ?? id}"` : 'Showing all branches', { icon: 'Eye', key: 'branch-view', action: { label: 'Go to the outline', run: () => navigate('outline') } });
    },
    fork: (id) => setCreating(id),
    state: (b, state) => { void changeState(b, state, latest.current.branches); },
    merge: (b) => { void merge(b); },
  }), [merge]);
  const fork = useCallback((id: string) => setCreating(id), []);

  const expandAll = () => setOpenIds(new Set(shown.flatMap((b) => [...storyOf(b, index).map((s) => s.beat.id), ...(contents.own.get(b.id) ?? []).flatMap((g) => g.items.map((e) => e.id))])));

  return (
    <div className="view">
      <ViewHeader title="Branches" icon="GitBranch" hue="coral" actions={<Button variant="primary" icon="Plus" onClick={() => setCreating('')}>New branch</Button>} />
      <div className="view-body">
        {branches.length === 0 ? (
          <EmptyState icon="GitBranch" hue="coral" title="No branches yet" actions={<Button icon="Plus" onClick={() => setCreating('')}>Add a branch</Button>} />
        ) : (
          <div className="stack gap-4">
            <BranchTree branches={branches} contents={contents} index={index} selected={selected} viewing={viewing} onSelect={select} onFork={fork} />
            {branches.length > 1 && <Section title="What differs" collapsible prefKey="branches.matrix"><DiffMatrix branches={branches} contents={contents} onSelect={select} /></Section>}
            <div className="row wrap gap-2">
              {branches.length > 1 && branches.map((b) => (
                <button key={b.id} type="button" className={cx('br-pick', isShown(b) && 'is-on')} data-hue={hueOf(b)} aria-pressed={isShown(b)} title={isShown(b) ? 'Hide this column' : 'Show this column'}
                  onClick={() => setChoice({ ...choice, [b.id]: !isShown(b) })}>
                  <span className="br-dot" /><span className="truncate">{b.name}</span><Icon name={isShown(b) ? 'Eye' : 'EyeOff'} size="sm" />
                </button>
              ))}
              <span className="spacer" />
              <Button variant="ghost" size="sm" onClick={expandAll}>Expand all</Button>
              <Button variant="ghost" size="sm" onClick={() => setOpenIds(new Set())}>Collapse all</Button>
            </div>
            <div ref={columns} className={cx('br-cols', single && 'is-single')}>
              {shown.map((b) => (
                <BranchColumn key={b.id} branch={b} index={index} groups={contents.own.get(b.id) ?? []} viewing={viewing === b.id} selected={!single && selected === b.id}
                  openIds={openIds} onToggle={toggle} actions={actions} />
              ))}
            </div>
            <DeletedLine types={TYPES} />
          </div>
        )}
      </div>
      {creating !== null && <NewBranch parent={creating} branches={branches} index={index} onDone={(b) => { setCreating(null); if (b) select(b.id); }} />}
    </div>
  );
}
