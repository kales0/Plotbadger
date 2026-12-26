// One version of the story, top to bottom: the idea, where it lands, the case for and against, its
// beats down a spine, and what else exists only here. Rows line up with the neighbouring columns.

import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Branch, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { EntityActions, EntityLink, EntitySheet, MarkdownEditor, omitAllBut, ReviewDot, Slide, useFlash, usePlainText } from '../../entity/index.ts';
import { useReviewing } from '../../lib/changes.ts';
import { storyFocus, useFocusTarget, useStoryFocus, viewFocus } from '../../lib/focus.ts';
import { openEntity, useIsSelected } from '../../lib/router.ts';
import { patchEntity, useBadger } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Button, Icon, IconTile, Menu, OptionSelect } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { weightClass } from '../outline/BeatRow.tsx';
import { COLOURS, hueOf, parentBranch, STATES, stateOf, storyOf } from './model.ts';
import type { Group } from './model.ts';

const quietly = (p: Promise<unknown>) => { void p.catch(() => undefined); };
/** Fields with a row of their own across the columns. */
const PARTS = ['premise', 'ending', 'pros', 'cons'].map((key) => ({ key, omit: omitAllBut('branches', key) }));
const PART_KEYS = PARTS.map((p) => p.key);
/** In the column already. */
const IN_COLUMN = ['name', 'summary', 'state', 'color', ...PART_KEYS, 'story'];
const NAMED = ['name'];
/** A beat's act and order are shown by its place on the page. */
const PLACED = ['name', 'act', 'order', 'parent', 'story'];

/** An entry you can read here: name and summary, opening downwards into the rest of it. */
const Entry = memo(function Entry({ entity: e, open, muted, faded, marker, onToggle }: { entity: Entity; open: boolean; muted?: boolean; faded?: boolean; marker?: ReactNode; onToggle: (id: string) => void }) {
  const flash = useFlash(e.id);
  const selected = useIsSelected(e.id);
  const summary = usePlainText(e.summary);
  const def = COLLECTION_BY_KEY[e.type];
  return (
    <div className={cx('br-entry', muted && !open && 'is-muted', flash && 'flash', selected && 'is-selected')}>
      {marker ?? <IconTile icon={def.icon} hue={def.hue} size="sm" />}
      <div className={cx('grow', faded && !selected && 'is-unfocused')}>
        <div className="br-entry-head">
          <button type="button" className="br-entry-toggle" aria-expanded={open} onClick={() => onToggle(e.id)}>
            <span className="br-entry-name">{asString(e.name) || e.id}</span>
            <Icon name="ChevronRight" size="sm" className="br-chevron" />
          </button>
          <ReviewDot id={e.id} />
        </div>
        {!open && summary && <p className="meta clamp-2">{summary}</p>}
        <Slide open={open}>
          <div className="br-entry-body">
            <EntitySheet id={e.id} omit={e.type === 'beats' ? PLACED : NAMED} dense />
            <Button variant="ghost" size="sm" icon="PanelRight" onClick={() => openEntity(e.id)}>Open in panel</Button>
          </div>
        </Slide>
      </div>
      <EntityActions id={e.id} className="ent-quiet" />
    </div>
  );
});

export interface ColumnActions {
  view: (id: string | null) => void;
  fork: (id: string) => void;
  state: (branch: Branch, state: string) => void;
  merge: (branch: Branch) => void;
}

export function BranchColumn({ branch: b, index, groups, viewing, selected, openIds, onToggle, actions }: {
  branch: Branch; index: BadgerIndex; groups: Group[]; viewing: boolean; selected: boolean;
  openIds: Set<string>; onToggle: (id: string) => void; actions: ColumnActions;
}) {
  const flash = useFlash(b.id);
  const [whole, setWhole] = useState(false);
  const listed = useMemo(() => groups.flatMap((g) => g.items.map((e) => e.id)), [groups]);
  const story = storyOf(b, index);
  const { active: focusing } = useStoryFocus();
  const target = useFocusTarget();
  // Seen from this version: some of its beats are in no other. Where the focus is not part of it, all of it is outside.
  const focus = storyFocus(focusing ? target : null, index, b.id);
  const changed = viewFocus(null, useReviewing(), index, b.id, useBadger((s) => s.review));
  const outside = (id: string) => (focusing && (!focus.active || focus.level(id) === 'out')) || changed.level(id) === 'out';
  const parent = parentBranch(b, index);
  const forkBeat = index.byId.get(asString(b.forkBeat));
  const state = stateOf(b);
  const others = groups.filter((g) => g.type !== 'beats');
  const colour = COLOURS.map((c): MenuItem => ({ label: <span className="row gap-2" data-hue={c.value}><span className="br-dot" />{c.label}</span>, checked: c.value === b.color, onSelect: () => quietly(patchEntity(b.id, { color: c.value })) }));
  const more: MenuItem[] = [
    { label: 'Park', icon: 'Archive', disabled: state === 'parked', onSelect: () => actions.state(b, 'parked') },
    { label: 'Reject', icon: 'X', danger: true, disabled: state === 'rejected', onSelect: () => actions.state(b, 'rejected') },
    'divider',
    { label: whole ? 'Show less' : 'Show more', icon: whole ? 'ChevronUp' : 'ChevronDown', onSelect: () => setWhole(!whole) },
  ];

  return (
    <article className={cx('br-col', selected && 'is-selected')} data-hue={hueOf(b)} data-branch={b.id} aria-label={b.name}>
      <header className={cx('br-part br-part-head', flash && 'flash')}>
        <div className="br-title">
          <Menu label="Colour" items={colour} trigger={(p) => <button type="button" className="br-dot-button" aria-label="Change colour" title="Change colour" {...p}><span className="br-dot" /></button>} />
          <div className="grow"><MarkdownEditor singleLine value={b.name} className="title" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(b.id, { name: v.trim() }) : undefined)} /></div>
          <ReviewDot id={b.id} />
          <OptionSelect label="State" value={state} options={STATES} clearable={false} onChange={(v) => { if (v) actions.state(b, v); }} />
        </div>
        <MarkdownEditor value={b.summary} className="muted" label="One-line pitch" placeholder="One-line pitch" onChange={(v) => patchEntity(b.id, { summary: v.trim() ? v : null })} />
        {(parent || forkBeat) && (
          <p className="meta">
            {parent && <>Forked from <EntityLink id={parent.id} /></>}{parent && forkBeat && ', '}
            {forkBeat && <>{parent ? 'diverges' : 'Diverges'} after <EntityLink id={forkBeat.id} /></>}
          </p>
        )}
        <div className="row wrap gap-1 br-actions">
          <Button size="sm" variant={viewing ? 'primary' : 'soft'} icon="Eye" onClick={() => actions.view(viewing ? null : b.id)}>{viewing ? 'Viewing. Show all branches' : 'View the story as this version'}</Button>
          <Button size="sm" icon="GitFork" onClick={() => actions.fork(b.id)}>Fork</Button>
          {state === 'chosen'
            ? <Button size="sm" icon="GitMerge" onClick={() => actions.merge(b)}>Merge into the shared story</Button>
            : <Button size="sm" icon="Check" onClick={() => actions.state(b, 'chosen')}>Choose this version</Button>}
          <EntityActions id={b.id} before={more} />
        </div>
        <Slide open={whole}><EntitySheet id={b.id} omit={IN_COLUMN} marked={PART_KEYS} listed={listed} dense /></Slide>
      </header>

      {PARTS.map((p) => <div key={p.key} className="br-part br-part-field"><EntitySheet id={b.id} omit={p.omit} dense /></div>)}

      <div className="br-part br-part-story">
        {story.length === 0 ? <p className="meta">No beats yet</p> : (
          <ol className="br-spine">
            {story.map((s, i) => {
              const newAct = i === 0 || story[i - 1].actId !== s.actId;
              return (
                <li key={s.beat.id} className={cx(s.moment && 'is-moment')}>
                  {newAct && <h3 className="label br-act">{index.byId.get(s.actId)?.name ?? 'Not in an act'}</h3>}
                  <Entry entity={s.beat} open={openIds.has(s.beat.id)} muted={!s.own} faded={outside(s.beat.id)} onToggle={onToggle}
                    marker={<span className={cx('br-mark', weightClass(s.beat.weight), !s.own && 'is-shared', outside(s.beat.id) && 'is-away')} aria-hidden />} />
                  {s.own && story.some((x) => !x.own) && <div className="br-own meta">Only in this version</div>}
                  {s.beat.id === b.forkBeat && <div className="br-split meta"><Icon name="GitFork" size="sm" />Diverges here</div>}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <div className="br-part br-part-rest">
        {others.length > 0 && <h3 className="strong br-rest-title">Only in this version</h3>}
        {others.map((g) => (
          <section key={g.type} className="br-group">
            <h4 className="label">{COLLECTION_BY_KEY[g.type].plural} {g.items.length}</h4>
            {changed.sort(g.items).map((e) => <Entry key={e.id} entity={e} open={openIds.has(e.id)} faded={changed.level(e.id) === 'out'} onToggle={onToggle} />)}
          </section>
        ))}
      </div>
    </article>
  );
}
