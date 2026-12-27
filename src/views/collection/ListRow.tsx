// One entry as a row: what it is, what is known about it, what it is connected to. Expands in place.

import { memo, useCallback, useMemo, useState } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import type { Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { EntityArt, BranchChips, ChangeChip, EntityActions, EntityChip, EntityPicker, EntitySheet, FieldValue, MarkdownEditor, ReviewDot, SheetValue, Slide, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';

/** People, places and things are looked for by sight: their rows always lead with a picture, a drawn one until they have an image. */
const PICTURED = new Set(['characters', 'locations', 'items', 'interactables']);
import { isFact } from '../../entity/SheetFields.tsx';
import { openEntity, useIsSelected } from '../../lib/router.ts';
import { mediaUrl, patchEntity, useEntity } from '../../lib/store.ts';
import { actorLabel, asRows, asString, asStrings, cx, fullDate, isEmpty, timeAgo } from '../../lib/util.ts';
import { Icon, IconButton, IconTile, openLightbox } from '../../ui/index.ts';
import { AgentFlag } from '../review/AskAgent.tsx';
import { ChangedFields, ChangedInside, Check, INTERACTIVE, LazySheet, LinkPills, Marked } from './parts.tsx';
import type { PickLinks } from './parts.tsx';
import { stateField } from './query.ts';
import type { RowInfo } from './rowInfo.ts';

/** Lists that are worked through one entry at a time: their rows say how old an entry is and who left it. */
const TRIAGED = new Set(['ideas', 'questions', 'requests']);
/** The head of the sheet under a chip says which entry it is. */
const PEEK_OMIT = ['name'];

/** A sentence as it compares with another: case, spacing and a last full stop or ellipsis put aside. */
const flat = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[.…]+$/, '').toLowerCase();

export interface RowActions {
  toggle: (id: string) => void;
  select: (id: string, range: boolean) => void;
  links: PickLinks;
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
  /** The entry its group is headed by, when the heading names one. */
  group?: string;
  /** Tree position; undefined in a plain list. */
  depth?: number;
  unfolded?: boolean;
  context?: boolean;
  /** Beats in story order: 'beat' for a beat of its own, 'moment' for one inside another. */
  flow?: 'beat' | 'moment';
  /** Not part of the story focus. */
  faded?: boolean;
}

/** References up to this many are all on the row, so the sheet need not repeat them. */
const MAX_REFS = 3;

/**
 * One fact of the row. An entry it names is a chip that opens that entry under the row's head (`onPeek`), where the
 * same chip in a sheet would leave the page: these entries are left out of the open row's connections, so there
 * is no other place on the page to read them.
 */
function Fact({ e, def, onPeek }: { e: Entity; def: FieldDef; onPeek: (id: string) => void }): ReactNode {
  const itself = useMemo(() => [e.id], [e.id]);
  const value = e[def.key];
  const save = (v: unknown) => patchEntity(e.id, { [def.key]: v ?? null });
  const quietly = (v: unknown) => { void save(v).catch(() => undefined); };
  const one = def.type === 'ref' ? asString(value) : '';
  const many = def.type === 'refs' ? asStrings(value) : [];
  return (
    <span className="sheet-fact">
      {def.type !== 'bool' && <span className="sheet-label">{def.label}</span>}
      {one ? (
        // Laid out as the sheet lays out a reference: the chip, its "x", and a pencil to choose another.
        <span className="row gap-1 ent-ref">
          <EntityChip id={one} onClick={() => onPeek(one)} onRemove={() => quietly(null)} />
          <EntityPicker to={def.to} value={[one]} exclude={itself} onChange={(ids) => quietly(ids[0])} trigger={(p) => <IconButton icon="Pencil" size="sm" label="Change" className="ent-quiet" {...p} />} />
        </span>
      ) : def.type === 'refs' ? (
        <>
          {many.slice(0, MAX_REFS).map((x) => <EntityChip key={x} id={x} onClick={() => onPeek(x)} />)}
          {many.length > MAX_REFS && <span className="meta">+{many.length - MAX_REFS}</span>}
        </>
      ) : def.type === 'select' || def.type === 'ref' || def.type === 'number'
        ? <SheetValue def={def} value={value} entityId={e.id} onChange={save} />
        : <FieldValue def={def} value={value} max={MAX_REFS} clamp="clamp-1" />}
    </span>
  );
}

/** An entry that a chip in the row's head names, read in place under that head: the sheet a connection opens into. */
function Peek({ id, of, onClose }: { id: string; of: string; onClose: () => void }) {
  const e = useEntity(id);
  if (!e) return null;
  const def = COLLECTION_BY_KEY[e.type];
  const name = asString(e.name) || id;
  return (
    <div className="lst-peek">
      <div className="lst-peek-head">
        <span className="conn-kind label" data-hue={def.hue}><Icon name={def.icon} size="sm" />{def.singular}</span>
        <span className="strong truncate">{name}</span>
        <ChangeChip id={id} counted={false} />
        <span className="spacer" />
        <IconButton icon="X" size="sm" label={`Close ${name}`} onClick={onClose} />
      </div>
      <EntitySheet id={id} from={of} omit={PEEK_OMIT} dense />
    </div>
  );
}

export const ListRow = memo(function ListRow({ e, info, facts, open, checked, act, words, snippetLabel, snippet, inside, group, depth, unfolded, context, flow, faded }: ListRowProps) {
  const { id } = e;
  const def = COLLECTION_BY_KEY[e.type];
  const state = stateField(def);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  // The entry a chip in the head was clicked for. Clicking the chip again closes it; it stays while it slides shut.
  const [peek, setPeek] = useState<{ id: string; on: boolean } | null>(null);
  const togglePeek = useCallback((other: string) => setPeek((cur) => ({ id: other, on: !(cur?.on && cur.id === other) })), []);
  const closePeek = useCallback(() => setPeek((cur) => cur && { ...cur, on: false }), []);
  const summary = usePlainText(e.summary);
  // The summary may be empty for a moment while it is being rewritten; its editor has to stay.
  const [writing, setWriting] = useState(false);
  const hasSummary = !!summary || (open && writing);
  const body = usePlainText(summary ? '' : asString(e.body).slice(0, 400));
  const name = asString(e.name) || id;
  // A name that is the summary itself would print one sentence twice. One that is its opening, cut short, gives way to the whole of it.
  const repeats = !!summary && flat(summary) === flat(name);
  const cutShort = !!summary && !repeats && /(…|\.{3})\s*$/.test(name) && flat(summary).startsWith(flat(name));
  const by = asString(e.createdBy);
  const madeAt = asString(e.createdAt);
  const made = TRIAGED.has(e.type) ? [timeAgo(madeAt), by && actorLabel(by)].filter(Boolean).join(' · ') : '';
  const hue = (e.type === 'branches' && (asString(e.color) as Hue)) || def.hue;
  const images = asRows<{ src?: unknown; caption?: unknown }>(e.images).filter((x) => asString(x.src));
  const cover = images[0];
  const showImages = (ev: { stopPropagation: () => void }) => { ev.stopPropagation(); openLightbox(images.map((x) => ({ src: asString(x.src), caption: asString(x.caption) || undefined })), 0); };

  const filled = facts.filter((f) => !isEmpty(e[f.key]));
  const short = filled.filter((f) => isFact(f, e[f.key]) || f.type === 'objects');
  const long = open ? [] : filled.filter((f) => !short.includes(f)).slice(0, 2);
  // Whatever stays on the row while it is open is left out of the sheet below it.
  const complete = (f: FieldDef) => (f.type === 'refs' ? asStrings(e[f.key]).length <= MAX_REFS : f.type !== 'objects' && f.type !== 'text');
  // A single picture without a caption is the one that leads the row: the strip under it would show it a second time.
  const pictured = images.length === 1 && !asString(cover?.caption);
  const omit = ['name', 'status', 'branches', 'flag', 'menu', ...(state ? ['state'] : []), ...(hasSummary ? ['summary'] : []), ...(pictured ? ['images'] : []), ...short.filter(complete).map((f) => f.key)].join('|');
  const onRow = open ? short.filter(complete) : short;
  /** The entries a fact names with a chip each. */
  const chipIds = (f: FieldDef): string[] => (f.type === 'ref' ? [asString(e[f.key])].filter(Boolean) : f.type === 'refs' ? asStrings(e[f.key]).slice(0, MAX_REFS) : []);
  // The pills only name entries, so whatever the row names already is left out of them.
  const named = new Set(short.flatMap(chipIds));
  if (group) named.add(group);
  // The open row lists every connection with what it is. Left out are only the entries whose chip says all of it.
  const listed = info ? onRow.flatMap((f) => chipIds(f).filter((x) => info.sole[x] === f.key)).join('|') : '';

  const free = (ev: MouseEvent) => !(ev.target as Element).closest(INTERACTIVE);
  const onClick = (ev: MouseEvent) => {
    if (!free(ev)) return;
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) { act.select(id, ev.shiftKey); return; }
    // Also the second click of a double click on a word: the word stays selected and the row as it is.
    if (window.getSelection()?.isCollapsed === false) return;
    act.toggle(id);
  };

  return (
    <div className={cx('lst-row', open && 'is-open', peek?.on && 'is-peeking', checked && 'is-checked', selected && 'is-selected', context && 'is-context', e.status === 'cut' && 'is-cut', faded && 'is-unfocused', flash && 'flash')} data-row={id} data-hue={hue}>
      {depth !== undefined && depth > 0 && <span className="lst-guides" aria-hidden>{Array.from({ length: depth }, (_, i) => <span key={i} />)}</span>}
      <div className="lst-body">
        {/* Shift selects a range of rows, not the text between them. */}
        <div className="lst-head" onClick={onClick} onMouseDown={(ev) => { if (ev.shiftKey && free(ev)) ev.preventDefault(); }}>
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
                : <span className={cx('ent-name strong', cutShort && 'clamp-2')}><Marked text={cutShort ? summary : name} words={words} /></span>}
              <ReviewDot id={id} />
              {/* An open row marks each changed field where it stands. */}
              {!open && <ChangedFields id={id} />}
              {e.type === 'beats' && <ChangedInside id={id} />}
              {inside && <span className="meta truncate">in {inside}</span>}
            </div>
            {hasSummary ? (open
              ? <MarkdownEditor value={e.summary} label={def.summaryLabel ?? 'Summary'} placeholder={def.summaryLabel ?? 'Summary'} onEditingChange={setWriting} onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
              : !repeats && !cutShort && <p className="lst-summary clamp-2"><Marked text={summary} words={words} /></p>
            ) : !open && body && <p className="lst-summary clamp-2">{body}</p>}
            {snippet && !open && <p className="meta"><span className="sheet-label">{snippetLabel}</span> <Marked text={snippet} words={words} /></p>}
            {onRow.length > 0 && <div className="lst-facts">{onRow.map((f) => <Fact key={f.key} e={e} def={f} onPeek={togglePeek} />)}</div>}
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
              {state
                ? <span className="sheet-fact"><SheetValue def={state} value={e[state.key]} entityId={id} onChange={(v) => patchEntity(id, { [state.key]: v ?? null })} /></span>
                : <StatusSelect status={e.status} onChange={(status) => { void patchEntity(id, { status }).catch(() => undefined); }} />}
              {e.type !== 'branches' && <BranchChips ids={e.branches} />}
              {made && <span className="meta" title={fullDate(madeAt) ? `Created ${fullDate(madeAt)}` : undefined}>{made}</span>}
            </span>
            {info && !open && <LinkPills id={id} info={info} hidden={named} onPick={act.links} />}
          </div>
          <span className="lst-tools">
            <EntityActions id={id} className="lst-quiet" />
            <AgentFlag id={id} quiet="lst-quiet" />
            <IconButton icon="Maximize2" size="sm" label="Open full view" className="lst-quiet" onClick={() => openEntity(id)} />
            {depth !== undefined && <IconButton icon="Plus" size="sm" label={`Add inside ${name}`} className="lst-quiet" onClick={() => act.addInside(id)} />}
            <button type="button" className="ui-iconbtn is-ghost is-sm lst-open" data-nav aria-expanded={open} aria-label={`${open ? 'Close' : 'Read'} ${name}`} onClick={() => act.toggle(id)}><Icon name="ChevronDown" size="sm" /></button>
          </span>
        </div>
        <Slide open={!!peek?.on}>{peek && <Peek id={peek.id} of={id} onClose={closePeek} />}</Slide>
        <Slide open={open}><div className="lst-sheet"><LazySheet id={id} omit={omit} listed={listed} /></div></Slide>
      </div>
    </div>
  );
});
