// Entries on the outline that are not beats: under the act they are in, or in no act and no beat at all.

import { memo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { coverOf, EntityActions, EntityPickerPanel, EntityTile, ReviewDot, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { openEntity, useIsSelected } from '../../lib/router.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { STORY_KINDS } from '../../story/loose.ts';
import { Chip, Icon, IconButton, Popover, Section } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { BranchDots } from './BeatRow.tsx';
import type { OutlineActions } from './BeatRow.tsx';
import { looseKey } from './staging.ts';
import type { Marks } from './staging.ts';

const ACTS: CollectionKey[] = ['acts'];
/** Where a press does its own job, so it does not start a drag. */
const OWN_JOB = 'button, a, input, textarea, select, [role="textbox"]';

interface LooseRowProps {
  id: string;
  /** '' = in no act. */
  act: string;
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

const LooseRow = memo(function LooseRow({ id, act, detailed, faded, dragging, movable, dots, moved, tile, actions }: LooseRowProps) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  const summary = usePlainText(e?.summary);
  const row = useRef<HTMLDivElement>(null);
  /** The chooser of an act is open. */
  const [choosing, setChoosing] = useState(false);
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
  // Putting it on a beat and moving it up or down are done by dragging. An act may be far from here, so that is
  // chosen from a list that can be searched, however many acts there are.
  const more = (): MenuItem[] => [
    ...(actions.acts().some((a) => a.id !== act) ? [{ label: act ? 'Move to act…' : 'Put in act…', icon: 'CornerDownRight', onSelect: () => setChoosing(true), disabled: !movable }] : []),
    ...(act ? [{ label: 'Move to Unassigned', icon: 'X', onSelect: () => actions.placeLoose(id, act, ''), disabled: !movable }] : []),
  ];
  // The whole row is the handle: a press anywhere on it that has no job of its own starts the drag.
  const onPress = (ev: PointerEvent<HTMLDivElement>) => {
    if (!movable || !(ev.target instanceof Element) || ev.target.closest(OWN_JOB)) return;
    actions.beginLooseDrag(id, act, ev);
  };

  return (
    <li data-item={key} className={cx('ol-item', dragging && 'is-dragging')}>
      <div
        ref={row} onPointerDown={onPress} data-hue={def.hue}
        className={cx('ol-row', movable && 'is-grabbable', tile && 'is-tile', flash && 'flash', selected && 'is-selected', e.status === 'cut' && 'is-cut', away && 'is-away')}
        {...(act ? { 'data-drop': 'loose', 'data-loose': id, 'data-act': act } : {})}
      >
        {movable
          ? <button type="button" className="ol-grip" data-handle={key} aria-label={`Move ${name}. Drag, or use the up and down arrow keys.`} onPointerDown={(ev) => actions.beginLooseDrag(id, act, ev)} onKeyDown={onKey}><Icon name="GripVertical" size="sm" /></button>
          : <span className="ol-grip" />}
        <span className="ol-marker">{coverOf(e) ? <img className="ol-thumb" src={coverOf(e)} alt="" loading="lazy" draggable={false} /> : e.type === 'characters' ? <EntityTile entity={e} /> : <span className="ol-kind"><Icon name={def.icon} size="sm" /></span>}</span>
        <div className={cx('ol-main', away && 'is-unfocused')}>
          <div className="ol-head">
            {tile ? <div className="ol-name"><span className="ent-name strong">{name}</span></div>
              : <div className="ol-line"><span className="ent-name strong truncate">{name}</span>{detailed && summary && <span className="muted truncate">{summary}</span>}</div>}
            <ReviewDot id={id} />
            {dots && <BranchDots ids={e.branches} />}
            {moved && <span className="meta">moved</span>}
            <span className="ol-tools"><EntityActions id={id} before={more} /></span>
            {!tile && <Chip hue={def.hue}>{def.singular}</Chip>}
            {!tile && <StatusSelect status={e.status} onChange={(status) => { void patchEntity(id, { status }).catch(() => undefined); }} />}
            <IconButton icon="Maximize2" size="sm" label="Open full view" onClick={() => openEntity(id)} />
          </div>
          {tile && (act || (detailed && summary)) && <p className="ol-tile-sub">{act && <span className="ol-tile-kind">{def.singular}</span>}{detailed && summary && <span className="muted">{summary}</span>}</p>}
        </div>
      </div>
      <Popover open={choosing} onClose={() => setChoosing(false)} anchor={row.current} placement="bottom-start" width="22rem" label={act ? 'Move to act' : 'Put in act'}>
        <EntityPickerPanel to={ACTS} value={[]} exclude={act ? [act] : undefined} allowCreate={false} placeholder={act ? 'Move to act' : 'Put in act'}
          onChange={([to]) => { if (to) actions.placeLoose(id, act, to); }} onClose={() => setChoosing(false)} />
      </Popover>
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
          <LooseRow key={id} id={id} act={act} detailed={look.detailed} faded={look.focus.level(id) === 'out'} dragging={look.dragging === key}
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
