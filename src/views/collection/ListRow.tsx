// One entry as a row: what it is, what is known about it, what it is connected to. Expands in place.

import { memo, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import type { CollectionKey, Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { EntityArt, BranchChips, EntityActions, FieldValue, MarkdownEditor, ReviewDot, SheetValue, Slide, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';

/** People, places and things are looked for by sight: their rows always lead with a picture, a drawn one until they have an image. */
const PICTURED = new Set(['characters', 'locations', 'items']);
import { isFact } from '../../entity/SheetFields.tsx';
import { openEntity, useIsSelected } from '../../lib/router.ts';
import { mediaUrl, patchEntity } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, isEmpty } from '../../lib/util.ts';
import { Icon, IconButton, IconTile, openLightbox } from '../../ui/index.ts';
import { AgentFlag } from '../review/AskAgent.tsx';
import { Check, LazySheet, LinkPills, Marked } from './parts.tsx';
import type { RowInfo } from './rowInfo.ts';

export interface RowActions {
  toggle: (id: string) => void;
  select: (id: string, range: boolean) => void;
  links: (anchor: HTMLElement, id: string, type: CollectionKey | null) => void;
  /** Tree: fold or unfold what is inside. */
  fold: (id: string) => void;
  /** Tree: start a new entry inside this one. */
  addInside: (id: string) => void;
}

export interface ListRowProps {
  e: Entity;
  info: RowInfo | undefined;
  /** Fields read on the row. */
  facts: FieldDef[];
  open: boolean;
  checked: boolean;
  act: RowActions;
  words: string[];
  snippetLabel?: string;
  snippet?: string;
  /** Name of the entry this one is part of, when the layout does not show it. */
  inside?: string;
  /** Tree position; undefined in a plain list. */
  depth?: number;
  unfolded?: boolean;
  context?: boolean;
  /** Beats in story order: 'beat' for a beat of its own, 'moment' for one inside another. */
  flow?: 'beat' | 'moment';
  /** Not part of the story focus. */
  faded?: boolean;
}

const INTERACTIVE = 'button, a, input, textarea, select, .ent-text, .slide, [data-entity], [role="textbox"], .ui-popover, .ui-overlay';
/** References up to this many are all on the row, so the sheet need not repeat them. */
const MAX_REFS = 3;

function Fact({ e, def }: { e: Entity; def: FieldDef }): ReactNode {
  const editable = def.type === 'select' || def.type === 'ref' || def.type === 'number';
  return (
    <span className="sheet-fact">
      {def.type !== 'bool' && <span className="sheet-label">{def.label}</span>}
      {editable
        ? <SheetValue def={def} value={e[def.key]} entityId={e.id} onChange={(v) => patchEntity(e.id, { [def.key]: v ?? null })} />
        : <FieldValue def={def} value={e[def.key]} max={MAX_REFS} clamp="clamp-1" />}
    </span>
  );
}

export const ListRow = memo(function ListRow({ e, info, facts, open, checked, act, words, snippetLabel, snippet, inside, depth, unfolded, context, flow, faded }: ListRowProps) {
  const { id } = e;
  const def = COLLECTION_BY_KEY[e.type];
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  const summary = usePlainText(e.summary);
  // The summary may be empty for a moment while it is being rewritten; its editor has to stay.
  const [writing, setWriting] = useState(false);
  const hasSummary = !!summary || (open && writing);
  const body = usePlainText(summary ? '' : asString(e.body).slice(0, 400));
  const name = asString(e.name) || id;
  const hue = (e.type === 'branches' && (asString(e.color) as Hue)) || def.hue;
  const images = asRows<{ src?: unknown; caption?: unknown }>(e.images).filter((x) => asString(x.src));
  const cover = images[0];
  const showImages = (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); openLightbox(images.map((x) => ({ src: asString(x.src), caption: asString(x.caption) || undefined })), 0); };

  const filled = facts.filter((f) => !isEmpty(e[f.key]));
  const short = filled.filter((f) => isFact(f, e[f.key]) || f.type === 'objects');
  const long = open ? [] : filled.filter((f) => !short.includes(f)).slice(0, 2);
  // Whatever stays on the row while it is open is left out of the sheet below it.
  const complete = (f: FieldDef) => (f.type === 'refs' ? asStrings(e[f.key]).length <= MAX_REFS : f.type !== 'objects' && f.type !== 'text');
  const omit = ['name', 'status', 'branches', 'flag', 'menu', ...(hasSummary ? ['summary'] : []), ...short.filter(complete).map((f) => f.key)].join('|');
  const onRow = open ? short.filter(complete) : short;

  const free = (ev: MouseEvent) => !(ev.target as Element).closest(INTERACTIVE);
  const onClick = (ev: MouseEvent) => {
    if (!free(ev)) return;
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { act.select(id, ev.shiftKey); return; }
    if (window.getSelection()?.isCollapsed === false) return;
    act.toggle(id); // a double click toggles twice, which leaves the row as it was
  };

  return (
    <div className={cx('lst-row', open && 'is-open', checked && 'is-checked', selected && 'is-selected', context && 'is-context', e.status === 'cut' && 'is-cut', faded && 'is-unfocused', flash && 'flash')} data-row={id} data-hue={hue}>
      {depth !== undefined && depth > 0 && <span className="lst-guides" aria-hidden>{Array.from({ length: depth }, (_, i) => <span key={i} />)}</span>}
      <div className="lst-body">
        <div
          className="lst-head" onClick={onClick}
          onMouseDown={(ev) => { if ((ev.detail > 1 || ev.shiftKey) && free(ev)) ev.preventDefault(); }}
          onDoubleClick={(ev) => { if (free(ev)) openEntity(id); }}
        >
          <Check checked={checked} name={name} onToggle={(range) => act.select(id, range)} />
          {depth !== undefined && (unfolded === undefined ? <span className="lst-fold" /> : (
            <button type="button" className="lst-fold" aria-expanded={unfolded} aria-label={`${unfolded ? 'Hide' : 'Show'} what is inside ${name}`} onClick={() => act.fold(id)}><Icon name="ChevronRight" size="sm" /></button>
          ))}
          {/* An entry with an image is known by it: the picture leads the row in place of the icon. */}
          {PICTURED.has(e.type) && !flow
            ? <EntityArt id={id} shape={e.type === 'characters' ? 'tall' : 'square'} className="lst-art" />
            : cover && !flow
            ? <button type="button" className="lst-thumb is-lead" aria-label={`Open the image of ${name}`} onClick={showImages}><img src={mediaUrl(asString(cover.src))} alt="" loading="lazy" /></button>
            : <span className={cx('lst-tile', flow && 'is-flow')}>{flow === 'moment' ? <span className="lst-moment" /> : <IconTile icon={def.icon} hue={hue} size="sm" />}</span>}
          <div className="lst-main">
            <div className="lst-title">
              {open
                ? <MarkdownEditor singleLine value={e.name} className="strong" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} />
                : <span className="ent-name strong"><Marked text={name} words={words} /></span>}
              <ReviewDot id={id} />
              {inside && <span className="meta truncate">in {inside}</span>}
            </div>
            {hasSummary ? (open
              ? <MarkdownEditor value={e.summary} label={def.summaryLabel ?? 'Summary'} placeholder={def.summaryLabel ?? 'Summary'} onEditingChange={setWriting} onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
              : <p className="lst-summary clamp-2"><Marked text={summary} words={words} /></p>
            ) : !open && body && <p className="lst-summary clamp-2">{body}</p>}
            {snippet && !open && <p className="meta"><span className="sheet-label">{snippetLabel}</span> <Marked text={snippet} words={words} /></p>}
            {onRow.length > 0 && <div className="lst-facts">{onRow.map((f) => <Fact key={f.key} e={e} def={f} />)}</div>}
            {long.map((f) => (
              <div key={f.key} className="lst-long"><span className="sheet-label">{f.label}</span><span className="muted"><FieldValue def={f} value={e[f.key]} clamp="clamp-1" /></span></div>
            ))}
          </div>
          {cover && flow && (
            <button type="button" className="lst-thumb" aria-label={`Open the image of ${name}`} onClick={showImages}>
              <img src={mediaUrl(asString(cover.src))} alt="" loading="lazy" />
            </button>
          )}
          <div className="lst-side">
            <span className="lst-marks">
              <StatusSelect status={e.status} onChange={(status) => { void patchEntity(id, { status }).catch(() => undefined); }} />
              {e.type !== 'branches' && <BranchChips ids={e.branches} />}
            </span>
            {info && <LinkPills id={id} info={info} onPick={act.links} />}
          </div>
          <span className="lst-tools">
            <EntityActions id={id} className="lst-quiet" />
            <AgentFlag id={id} quiet="lst-quiet" />
            <IconButton icon="PanelRight" size="sm" label="Open in panel" className="lst-quiet" onClick={() => openEntity(id)} />
            {depth !== undefined && <IconButton icon="Plus" size="sm" label={`Add inside ${name}`} className="lst-quiet" onClick={() => act.addInside(id)} />}
            <button type="button" className="ui-iconbtn is-ghost is-sm lst-open" data-nav aria-expanded={open} aria-label={`${open ? 'Close' : 'Read'} ${name}`} onClick={() => act.toggle(id)}><Icon name="ChevronDown" size="sm" /></button>
          </span>
        </div>
        <Slide open={open}><div className="lst-sheet"><LazySheet id={id} omit={omit} /></div></Slide>
      </div>
    </div>
  );
});
