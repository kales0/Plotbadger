// What is waiting for the author, as one stacked list: requests, questions, gaps, pieces without a place, and changes to review.

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import { EntityChip, quickCreate, useFieldOptions } from '../../entity/index.ts';
import { setReviewing, useMarks, useReviewing } from '../../lib/changes.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { navigate } from '../../lib/router.ts';
import { useBadger, useCollection, useIndex } from '../../lib/store.ts';
import { asString, asStrings, plural } from '../../lib/util.ts';
import { looseEntries } from '../../story/loose.ts';
import type { StoryModel } from '../../story/storyModel.ts';
import { Button, Chip, IconButton, Menu, Section, tipProps } from '../../ui/index.ts';
import { requestState } from '../review/AskAgent.tsx';
import { fieldOf, live, Pick, rank } from './EntryLists.tsx';
import { EntryRow, useOpenSet } from './inplace.tsx';

/** Lines of a group on show before "Show all". */
const FIRST = 5;
/** A group is only cut short when that hides more lines than this: "Show all" for one more line is not worth a click. */
const SPARE = 2;
/** Entries named at the end of a line before "+n". */
const NAMED = 2;
const PRIORITY = fieldOf('questions', 'priority');
const STATE = ['state'];
const PRIORITY_STATE = ['priority', 'state'];
const NOTHING: string[] = [];

function Group({ label, items, omit = NOTHING, open, end }: {
  label: string; items: Entity[]; omit?: string[]; open: ReturnType<typeof useOpenSet>; end?: (e: Entity, open: boolean) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const focus = useViewFocus();
  const sorted = useMemo(() => focus.sort(items), [items, focus]);
  if (!items.length) return null;
  const long = items.length > FIRST + SPARE;
  return (
    <section className="dash-todo-group">
      <h3 className="meta dash-todo-label">{label}<span>{items.length}</span></h3>
      <ul className="dash-todo-list">
        {(long && !all ? sorted.slice(0, FIRST) : sorted).map((e) => (
          <EntryRow key={e.id} id={e.id} open={open.isOpen(e.id)} onToggle={open.toggle} omit={omit} faded={focus.level(e.id) === 'out'}>{end?.(e, open.isOpen(e.id))}</EntryRow>
        ))}
      </ul>
      {long && <Button size="sm" variant="ghost" className="dash-todo-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${items.length}`}</Button>}
    </section>
  );
}

const kindOf = (e: Entity): ReactNode => <Chip hue={COLLECTION_BY_KEY[e.type].hue}>{COLLECTION_BY_KEY[e.type].singular}</Chip>;

/**
 * The entries a line is about, at its end: the first two as chips, the others as a number that names them when pointed at.
 * Not on an open line, where the entry itself lists them all.
 */
function About({ ids, label, hidden }: { ids: string[]; label?: string; hidden?: boolean }) {
  const names = useBadger((s) => ids.slice(NAMED).map((id) => asString(s.entities[id]?.name) || id).join(', '));
  if (!ids.length || hidden) return null;
  return (
    <span className="dash-about">
      {label && <span className="meta">{label}</span>}
      {ids.slice(0, NAMED).map((id) => <EntityChip key={id} id={id} />)}
      {ids.length > NAMED && <span className="meta" {...tipProps(names)}>+{ids.length - NAMED}</span>}
    </span>
  );
}

const refs = (value: unknown): string[] => [...new Set(asStrings(value))];

export function ToDo({ model }: { model: StoryModel }) {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const open = useOpenSet('dash.open.todo');
  const reviewing = useReviewing();
  const { total: changes } = useMarks();
  const priorities = useFieldOptions(PRIORITY);
  const allRequests = useCollection('requests');
  const allQuestions = useCollection('questions');

  const requests = useMemo(() => allRequests.filter((e) => ['open', 'in-progress'].includes(requestState(e))), [allRequests]);
  const questions = useMemo(() => live(allQuestions)
    .filter((q) => q.state !== 'decided' && q.state !== 'deferred')
    .sort((a, b) => rank(priorities, a.priority) - rank(priorities, b.priority)), [allQuestions, priorities]);
  const gaps = useMemo(() => [...model.position.keys()].flatMap((id) => { const b = index.byId.get(id); return b?.weight === 'gap' ? [b] : []; }), [model, index]);
  const unassigned = useMemo(() => live(looseEntries(index, branch).nowhere).filter((e) => inBranch(e, branch, index)), [index, branch]);

  const count = requests.length + questions.length + gaps.length + unassigned.length;
  if (!count && !changes) return null;
  const add = async (type: 'questions' | 'requests') => {
    const e = await quickCreate(type);
    if (e) open.toggle(e.id);
  };
  return (
    <Section
      title="To do" icon="ListChecks" hue="butter" count={count} collapsible prefKey="dash.todo"
      actions={(
        <Menu
          label="To do" placement="bottom-end"
          items={[
            { label: 'New question', icon: 'Plus', onSelect: () => { void add('questions'); } },
            { label: 'New request', icon: 'Plus', onSelect: () => { void add('requests'); } },
            'divider',
            { label: 'All questions', onSelect: () => navigate('c', 'questions') },
            { label: 'All requests', onSelect: () => navigate('review', undefined, { tab: 'requests' }) },
          ]}
          trigger={(p) => <IconButton size="sm" icon="Ellipsis" label="More" {...p} />}
        />
      )}
    >
      <div className="dash-todo">
        <Group label="Open requests" items={requests} omit={STATE} open={open} end={(e, isOpen) => <><About ids={refs(e.targets)} label="about" hidden={isOpen} /><Pick e={e} field="state" always /></>} />
        <Group label="Open questions" items={questions} omit={PRIORITY_STATE} open={open} end={(e, isOpen) => <><About ids={refs(e.blocks)} label="blocks" hidden={isOpen} /><Pick e={e} field="priority" always /><Pick e={e} field="state" always /></>} />
        <Group label="Gaps to fill" items={gaps} open={open} end={(e, isOpen) => <About ids={refs(model.actOf.get(e.id))} hidden={isOpen} />} />
        <Group label="Unassigned" items={unassigned} open={open} end={kindOf} />
        {changes > 0 && (
          <div className="dash-todo-group dash-todo-changes">
            <Button size="sm" variant="ghost" icon="Inbox" onClick={() => setReviewing(!reviewing)}>
              {reviewing ? 'Stop showing the unreviewed changes on every page' : `Show the ${plural(changes, 'unreviewed change')} on every page`}
            </Button>
          </div>
        )}
      </div>
    </Section>
  );
}
