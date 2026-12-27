// Entries on the outline that are not beats: under the act they are in, or in no act and no beat at all.

import { memo } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { coverOf, EntityActions, EntitySheet, EntityTile, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { useIsSelected } from '../../lib/router.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { STORY_KINDS } from '../../story/loose.ts';
import { Chip, Icon, IconButton, Section } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { BranchDots } from './BeatRow.tsx';
import type { OutlineActions } from './BeatRow.tsx';
import { looseKey } from './staging.ts';
import type { Marks } from './staging.ts';

/** On the row itself while it is open. */
const ON_ROW = ['name', 'status'];
/** A tile only carries the name; its status is with the rest of the entry. */
const ON_TILE = ['name'];

interface LooseRowProps {
  id: string;
  /** '' = in no act. */
  act: string;
  open: boolean;
  detailed: boolean;
  /** Not in the story focus. */
  faded: boolean;
  dragging: boolean;
  movable: boolean;
  dots: boolean;
  /** Dragged here and not applied yet. */
  moved: boolean;
  /** In a tray beside the beats: a narrow tile, the name over its kind and summary. */
  tile: boolean;
  actions: OutlineActions;
}

const LooseRow = memo(function LooseRow({ id, act, open, detailed, faded, dragging, movable, dots, moved, tile, actions }: LooseRowProps) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  const summary = usePlainText(e?.summary);
  if (!e) return null;

  const def = COLLECTION_BY_KEY[e.type];
  const name = asString(e.name) || id;
  const key = looseKey(act || null, id);
  const away = faded && !selected;
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    actions.stepLoose(id, act, ev.key === 'ArrowUp' ? 'up' : 'down');
  };
  const more = (): MenuItem[] => {
    const others = actions.acts().filter((a) => a.id !== act);
    const beats = act ? actions.beatsFor(act, id) : [];
    return [
      ...(beats.length ? [{ heading: 'Put on beat' }, ...beats.map((b) => ({ label: b.name, onSelect: () => actions.attach(id, act, b.id), disabled: !movable })), 'divider' as const] : []),
      ...(act ? [
        { label: 'Move up', icon: 'ArrowUp', onSelect: () => actions.stepLoose(id, act, 'up'), disabled: !movable },
        { label: 'Move down', icon: 'ArrowDown', onSelect: () => actions.stepLoose(id, act, 'down'), disabled: !movable },
        { label: 'Move to Unassigned', icon: 'X', onSelect: () => actions.placeLoose(id, act, ''), disabled: !movable },
      ] : []),
      ...(others.length ? [{ heading: act ? 'Move to' : 'Put in' }, ...others.map((a) => ({ label: a.name, onSelect: () => actions.placeLoose(id, act, a.id), disabled: !movable }))] : []),
    ];
  };
  // As on a beat: the empty part of a row opens it, everything with its own job keeps it.
  const onRow = (ev: MouseEvent) => {
    if (!(ev.target instanceof Element) || !ev.currentTarget.contains(ev.target)) return;
    if (ev.target.closest('button, a, input, textarea, select, [role="textbox"], .slide, .ol-grip') || window.getSelection()?.isCollapsed === false) return;
    actions.toggleOpen(id);
  };

  return (
    <li data-item={key} className={cx('ol-item', dragging && 'is-dragging')}>
      <div
        onClick={onRow} data-hue={def.hue}
        className={cx('ol-row', tile && 'is-tile', flash && 'flash', selected && 'is-selected', e.status === 'cut' && 'is-cut', away && 'is-away')}
        {...(act ? { 'data-drop': 'loose', 'data-loose': id, 'data-act': act } : {})}
      >
        {movable
          ? <button type="button" className="ol-grip" data-handle={key} aria-label={`Move ${name}. Drag, or use the up and down arrow keys.`} onPointerDown={(ev) => actions.beginLooseDrag(id, act, ev)} onKeyDown={onKey}><Icon name="GripVertical" size="sm" /></button>
          : <span className="ol-grip" />}
        <span className="ol-marker">{coverOf(e) ? <img className="ol-thumb" src={coverOf(e)} alt="" loading="lazy" draggable={false} /> : e.type === 'characters' ? <EntityTile entity={e} /> : <span className="ol-kind"><Icon name={def.icon} size="sm" /></span>}</span>
        <div className={cx('ol-main', away && 'is-unfocused')}>
          <div className="ol-head">
            {open
              ? <div className="ol-name"><MarkdownEditor singleLine value={e.name} className="ent-name strong" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
              : tile ? <div className="ol-name"><span className="ent-name strong">{name}</span></div>
              : <div className="ol-line"><span className="ent-name strong truncate">{name}</span>{detailed && summary && <span className="muted truncate">{summary}</span>}</div>}
            <ReviewDot id={id} />
            {dots && <BranchDots ids={e.branches} />}
            {moved && <span className="meta">moved</span>}
            <span className="ol-tools"><EntityActions id={id} before={more} /></span>
            {!tile && <Chip hue={def.hue}>{def.singular}</Chip>}
            {!tile && <StatusSelect status={e.status} onChange={(status) => { void patchEntity(id, { status }).catch(() => undefined); }} />}
            <IconButton icon={open ? 'ChevronUp' : 'ChevronDown'} size="sm" label={open ? 'Show less' : 'Show more'} aria-expanded={open} onClick={() => actions.toggleOpen(id)} />
          </div>
          {tile && !open && (act || (detailed && summary)) && <p className="ol-tile-sub">{act && <span className="ol-tile-kind">{def.singular}</span>}{detailed && summary && <span className="muted">{summary}</span>}</p>}
          <Slide open={open}><div className="ol-sheet"><EntitySheet id={id} omit={tile ? ON_TILE : ON_ROW} dense /></div></Slide>
        </div>
      </div>
    </li>
  );
});

/** What the lists need to know. Rows only receive the primitives they use. */
export interface LooseLook {
  open: ReadonlySet<string>;
  focus: StoryFocus;
  detailed: boolean;
  dots: boolean;
  movable: boolean;
  /** data-item of the row being dragged. */
  dragging: string | null;
  marks: Marks;
  /** Draw the entries as tiles. */
  tile?: boolean;
  actions: OutlineActions;
}

export function LooseList({ entries, act, look }: { entries: Entity[]; act: string; look: LooseLook }) {
  return (
    <ul className="ol-also">
      {entries.map(({ id }) => {
        const key = looseKey(act || null, id);
        return (
          <LooseRow key={id} id={id} act={act} open={look.open.has(id)} detailed={look.detailed} faded={look.focus.level(id) === 'out'} dragging={look.dragging === key}
            movable={look.movable} dots={look.dots} moved={look.marks.loose.has(key)} tile={!!look.tile} actions={look.actions} />
        );
      })}
    </ul>
  );
}

/** Story material that is in no act and in no beat, so that nothing goes unseen. `alone`: it is all the page shows, so it is always open. */
export function Nowhere({ entries, total, alone, look, filter, tray }: { entries: Entity[]; total: number; alone: boolean; look: LooseLook; filter: ReactNode; /** Inside an act's tray: open until it is closed there. */ tray?: boolean }) {
  const kinds: [CollectionKey, Entity[]][] = STORY_KINDS.map((kind) => [kind, entries.filter((e) => e.type === kind)]);
  return (
    <div className="ol-nowhere" data-drop="nowhere">
      <Section title="Unassigned" count={total} collapsible={!alone} defaultOpen={!!tray} prefKey={tray ? 'outline.trayNowhere' : 'outline.nowhere'}
        actions={<>{entries.length !== total && <span className="meta">{entries.length} shown</span>}{filter}</>}>
        {kinds.map(([kind, list]) => list.length > 0 && (
          <div key={kind} className="ol-kindgroup">
            <h3 className="label ol-also-label">{COLLECTION_BY_KEY[kind].plural}</h3>
            {/* These have no order of their own, so what changed can come first. */}
            <LooseList entries={look.focus.changes ? look.focus.sort(list) : list} act="" look={look} />
          </div>
        ))}
      </Section>
    </div>
  );
}
