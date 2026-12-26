// One whole entry as something to read: its text, its facts, its reasoning, what it is connected to.
// Everything on it is edited by clicking it. Generated from the schema; used in list rows, views and the drawer.

import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Entity, WebRef } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { patchEntity, useEntity, useIndex, useBadger } from '../lib/store.ts';
import { asRows, asString, cx, isEmpty } from '../lib/util.ts';
import { visibleBeats } from '../story/appearances.ts';
import { StorySpine } from '../story/StorySpine.tsx';
import { AgentFlag } from '../views/review/AskAgent.tsx';
import { Button, IconButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Popover.tsx';
import type { MenuItem } from '../ui/Popover.tsx';
import { ConnectionList } from './Connections.tsx';
import { EntityActions } from './EntityActions.tsx';
import { StatusSelect } from './EntityChip.tsx';
import { RefsField } from './EntityPicker.tsx';
import { TagsEditor } from './FieldEditor.tsx';
import { ImageStrip } from './ImageStrip.tsx';
import { LinksEditor, safeHref, UrlList } from './Links.tsx';
import { Markdown } from './Markdown.tsx';
import { MarkdownEditor } from './MarkdownEditor.tsx';
import { NotesThread } from './NotesThread.tsx';
import { OtherData, otherData } from './OtherData.tsx';
import { RationaleEditor, RationaleView } from './RationaleEditor.tsx';
import { connectionGroups } from './relations.ts';
import { ReviewBanner } from './ReviewBanner.tsx';
import { AddChip, isFact, SheetValue, Start, storedValue, useHeld } from './SheetFields.tsx';
import type { Held } from './SheetFields.tsx';
import { Slide } from './Slide.tsx';

export interface EntitySheetProps {
  id: string;
  /**
   * What the host already shows. Any field key, or a base key: name, summary, status, branches, tags, images,
   * body, rationale, links, urls, notes. Also 'story' (the story line), 'flag' (the flag for an agent), 'menu' (the menu of actions),
   * 'connections' (links and connected entries; a new link can still be added unless 'links' is left out as well),
   * 'review' (what an agent changed) and 'other' (data the schema does not know). A host that leaves out
   * 'connections' lists the connected entries itself, with ConnectionList.
   */
  omit?: string[];
  /** Connected entries that the host lists itself, text included. Keep the array stable. */
  listed?: string[];
  /** Set when this sheet is open under the connections of another entry: that entry is left out, and the connections here do not open further. */
  from?: string;
  /** Goes between the written text and what follows it (reasoning, notes, web links). */
  afterText?: ReactNode;
  /** Tighter spacing, for use inside a row. */
  dense?: boolean;
}

const NOTHING: string[] = [];
/** How many empty fields are offered by name; the rest wait under "More". */
const MAX_CHIPS = 4;

/** Read-first, click-to-edit rendering of one whole entry. Only what is filled in is shown. */
export const EntitySheet = memo(function EntitySheet({ id, omit = NOTHING, listed = NOTHING, ...rest }: EntitySheetProps) {
  const e = useEntity(id);
  return e && COLLECTION_BY_KEY[e.type] ? <Sheet key={id} e={e} omit={omit} listed={listed} {...rest} /> : null;
});

/** For `omit`: everything except one field of the collection. */
export const omitAllBut = (type: CollectionKey, key: string): string[] =>
  [...BASE_KEYS, 'story', 'connections', 'review', 'other', 'menu', ...COLLECTION_BY_KEY[type].fields.map((f) => f.key)].filter((k) => k !== key);

function Block({ label, tools, children, className, onFocus }: { label?: ReactNode; tools?: ReactNode; children: ReactNode; className?: string; onFocus?: () => void }) {
  return (
    <section className={cx('sheet-block', className)} onFocus={onFocus}>
      {(label || tools) && <div className="sheet-block-head">{label && <span className="sheet-label">{label}</span>}{tools}</div>}
      {children}
    </section>
  );
}

/** Something seldom needed, closed until asked for. */
function Fold({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sheet-fold">
      <button type="button" className="sheet-add" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="ChevronRight" size="sm" />{label}<span>{count}</span></button>
      <Slide open={open}><div className="sheet-fold-body">{children}</div></Slide>
    </div>
  );
}

/** A long value: quiet label, then the text, bullets or rows. */
function LongField({ def, e, held, save, spaced }: { def: FieldDef; e: Entity; held: Held; save: (key: string, value: unknown) => Promise<unknown>; spaced: boolean }) {
  // Lists save blank rows while they are being written, so the block must not leave when it looks empty.
  const keep = def.type === 'longtext' || def.type === 'text' ? undefined : () => held.hold(def.key);
  return (
    <Block label={def.label} className={cx(`is-${def.type}`, spaced && 'is-spaced')} onFocus={keep}>
      <SheetValue
        def={def} value={e[def.key]} entityId={e.id} start={held.starts(def.key)}
        onChange={(v) => save(def.key, v)} onEditing={(on) => held.editing(def.key, on)}
      />
    </Block>
  );
}

/** The reasoning reads as a short chain; clicking it opens the full chain editor in its place. */
function Reasoning({ value, onChange, start, onEditing }: { value: unknown; onChange: (v: unknown) => Promise<unknown>; start: boolean; onEditing: (on: boolean) => void }) {
  const [editing, set] = useState(start);
  const setEditing = (on: boolean) => { set(on); onEditing(on); };
  return (
    <Block label="Reasoning" className="is-wide" tools={(
      editing ? <Button size="sm" variant="ghost" icon="Check" onClick={() => setEditing(false)}>Done</Button>
        : <IconButton icon="Pencil" size="sm" label="Edit reasoning" className="ent-quiet" onClick={() => setEditing(true)} />
    )}>
      {editing ? <RationaleEditor value={value} onChange={onChange} /> : (
        <div className="sheet-click" onClick={(ev) => {
          if (window.getSelection()?.isCollapsed === false || (ev.target as Element).closest('a, button, [data-entity]')) return;
          setEditing(true);
        }}><RationaleView value={value} /></div>
      )}
    </Block>
  );
}

function WebLinks({ value, onChange, start, onEditing }: { value: unknown; onChange: (v: unknown) => Promise<unknown>; start: boolean; onEditing: (on: boolean) => void }) {
  const [editing, set] = useState(start);
  const setEditing = (on: boolean) => { set(on); onEditing(on); };
  return (
    <Block label="Web links" tools={(
      editing ? <Button size="sm" variant="ghost" icon="Check" onClick={() => setEditing(false)}>Done</Button>
        : <IconButton icon="Pencil" size="sm" label="Edit web links" className="ent-quiet" onClick={() => setEditing(true)} />
    )}>
      {editing ? <Start on={start} find=".ent-add" press><UrlList value={value} onChange={onChange} /></Start> : (
        <ul className="sheet-urls">
          {asRows<WebRef>(value).map((u, i) => {
            const url = asString(u.url);
            const href = safeHref(url);
            const text = asString(u.title) || url || 'No address yet';
            return (
              <li key={i}>
                {href ? <a href={href} target="_blank" rel="noopener noreferrer">{text}</a> : <span>{text}</span>}
                {!!u.note && <span className="meta"> <Markdown inline text={u.note} /></span>}
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

interface Offer { key: string; label: string; def?: FieldDef }

/** The empty fields under "More": schema fields under their group names, then what every entry can have. */
function moreItems(fields: FieldDef[], base: Offer[], pick: (offer: Offer) => void): MenuItem[] {
  const item = (o: Offer): MenuItem => ({ label: o.label, onSelect: () => pick(o) });
  const groups = new Map<string, FieldDef[]>();
  for (const f of fields) {
    const name = f.group ?? '';
    const list = groups.get(name);
    if (list) list.push(f); else groups.set(name, [f]);
  }
  const named = [...groups.keys()].some(Boolean);
  const items = [...groups].flatMap(([name, list]): MenuItem[] => [
    ...(named ? [{ heading: name || 'Details' }] : []),
    ...list.map((f) => item({ key: f.key, label: f.label, def: f })),
  ]);
  if (items.length && base.length) items.push('divider');
  return [...items, ...base.map(item)];
}

function Sheet({ e, omit, listed, from, afterText, dense }: Omit<EntitySheetProps, 'id'> & { e: Entity; omit: string[]; listed: string[] }) {
  const { id, type } = e;
  const def = COLLECTION_BY_KEY[type];
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const held = useHeld();
  const skip = useMemo(() => new Set(omit), [omit]);
  // A host starts showing some fields once they have a value. One being written here stays here until it is left.
  const shows = (key: string) => !skip.has(key) || held.has(key);
  const filled = (key: string) => shows(key) && (!isEmpty(e[key]) || held.has(key));

  const { track } = held;
  const save = useCallback((key: string, value: unknown) => track(key, patchEntity(id, { [key]: storedValue(value) })), [id, track]);

  const beats = useMemo(() => (skip.has('story') ? NOTHING : visibleBeats(id, index, branch)), [skip, type, id, index, branch]);
  const connections = useMemo(() => (skip.has('connections') ? [] : connectionGroups(id, index, { except: from ? [...listed, from] : listed })), [skip, id, index, listed, from]);
  const other = useMemo(() => (skip.has('other') ? [] : otherData(e)), [skip, e]);

  const fields = def.fields.filter((f) => !f.arranges && shows(f.key));
  // A field keeps its place while it is being typed in, even if the text grows past the length of a fact.
  const places = useRef(new Map<string, boolean>());
  const asFact = (f: FieldDef): boolean => {
    const before = places.current.get(f.key);
    if (before !== undefined && held.has(f.key)) return before;
    const now = isFact(f, e[f.key]);
    places.current.set(f.key, now);
    return now;
  };
  const present = fields.filter((f) => filled(f.key));
  const facts = present.filter(asFact);
  const blocks = present.filter((f) => !facts.includes(f));
  const missing = fields.filter((f) => !filled(f.key));

  const { images } = e;
  const hasImages = !isEmpty(images);
  const notes = asRows(e.notes);
  const showNotes = shows('notes') && (notes.some((n) => !n.resolved) || held.has('notes'));
  const oldNotes = shows('notes') && !showNotes ? notes.length : 0;
  // A host that shows the connections itself still gets the links here while one is being added.
  const showLinks = shows('links') && (held.has('links') || (shows('connections') && !isEmpty(e.links)));
  const linksAside = showLinks && shows('connections');
  const side = linksAside || connections.length > 0;
  const marks = ['status', 'branches', 'tags'].filter((k) => shows(k) && (k === 'status' || (!(k === 'branches' && type === 'branches') && filled(k))));

  // At the end of the line with the status, or of the last line when the host shows the status itself.
  const tools = (shows('flag') || shows('menu')) && (
    <span className="sheet-tools">
      {shows('menu') && <EntityActions id={id} className="ent-quiet" />}
      {shows('flag') && <AgentFlag id={id} quiet="ent-quiet" />}
    </span>
  );

  const bodyLabel = def.bodyLabel ?? 'Body';
  const summaryLabel = def.summaryLabel ?? 'Summary';

  // What could be filled in next: the most useful by name, everything else under "More".
  const offers: Offer[] = [
    ...(shows('summary') && !filled('summary') ? [{ key: 'summary', label: summaryLabel }] : []),
    ...(shows('body') && !filled('body') ? [{ key: 'body', label: bodyLabel }] : []),
    ...[...missing.filter((f) => f.card), ...missing.filter((f) => !f.card)].map((f) => ({ key: f.key, label: f.label, def: f })),
  ];
  const chips = offers.slice(0, MAX_CHIPS);
  // In some collections the body itself is called "More".
  const moreLabel = !chips.length ? 'Add' : chips.some((o) => o.label === 'More') ? 'Other fields' : 'More';
  const waiting = missing.filter((f) => !chips.some((o) => o.key === f.key));
  const base: Offer[] = [
    { key: 'rationale', label: 'Reasoning', on: !filled('rationale') },
    { key: 'images', label: 'Image', on: !hasImages && !held.has('images') },
    { key: 'links', label: 'Link', on: !showLinks },
    { key: 'urls', label: 'Web link', on: !filled('urls') },
    { key: 'tags', label: 'Tags', on: !marks.includes('tags') },
    { key: 'branches', label: 'Branch', on: type !== 'branches' && !marks.includes('branches') },
    { key: 'notes', label: 'Note', on: !showNotes },
  ].filter((o) => o.on && shows(o.key));
  const pick = (o: Offer) => { if (o.def?.type === 'bool') void save(o.key, true).catch(() => undefined); else held.hold(o.key, true); };
  /** An empty field that was revealed and then left alone goes back among the ones to add. */
  const leave = (key: string) => () => { if (isEmpty(e[key])) held.editing(key, false); };
  const links = showLinks && (
    <div className="sheet-links">
      <Start on={held.starts('links')} find=".ent-add" press onLeave={leave('links')}><LinksEditor value={e.links} entityId={id} onChange={(v) => save('links', v)} /></Start>
    </div>
  );

  return (
    <div className={cx('sheet', dense && 'is-dense')} ref={setRoot} data-hue={def.hue}>
      <div className={cx('sheet-cols', side && 'has-side')}>
        <div className="sheet-main">
          {shows('name') && <MarkdownEditor singleLine value={e.name} className="title" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? save('name', v.trim()) : undefined)} />}
          {marks.length > 0 && (
            <div className="sheet-facts">
              {marks.includes('status') && <span className="sheet-fact"><StatusSelect status={e.status} onChange={(s) => { void save('status', s).catch(() => undefined); }} /></span>}
              {marks.includes('branches') && <span className="sheet-fact"><Start on={held.starts('branches')} find="button" press onLeave={leave('branches')}><RefsField to={['branches']} value={e.branches} onChange={(v) => { void save('branches', v).catch(() => undefined); }} /></Start></span>}
              {marks.includes('tags') && <span className="sheet-fact"><Start on={held.starts('tags')} find="input" onLeave={leave('tags')}><TagsEditor value={e.tags} onChange={(v) => save('tags', v)} /></Start></span>}
              {tools}
            </div>
          )}
          {filled('summary') && (
            <MarkdownEditor value={e.summary} className="sheet-lead" label={summaryLabel} placeholder={summaryLabel} autoFocus={held.starts('summary')}
              onChange={(v) => save('summary', v.trim() ? v : undefined)} onEditingChange={(on) => held.editing('summary', on)} />
          )}
          {type === 'beats' && shows('story') ? <StorySpine size="md" selected={id} /> : beats.length > 0 && <StorySpine size="md" highlight={beats} />}
          {shows('images') && (
            <div className={cx('sheet-images', !hasImages && !held.has('images') && 'is-none')}>
              <Start on={held.starts('images')} find="button"><ImageStrip value={images} onChange={(v) => save('images', v)} dropArea={root} /></Start>
            </div>
          )}
          {facts.length > 0 && (
            <div className="sheet-facts">
              {facts.map((f) => (
                <span key={f.key} className="sheet-fact">
                  {f.type !== 'bool' && <span className="sheet-label">{f.label}</span>}
                  <SheetValue def={f} value={e[f.key]} entityId={id} start={held.starts(f.key)} onChange={(v) => save(f.key, v)} onEditing={(on) => held.editing(f.key, on)} />
                </span>
              ))}
            </div>
          )}
          {filled('body') && (
            <Block className="is-longtext" label={bodyLabel}>
              <MarkdownEditor value={e.body} label={bodyLabel} placeholder={bodyLabel} autoFocus={held.starts('body')}
                onChange={(v) => save('body', v.trim() ? v : undefined)} onEditingChange={(on) => held.editing('body', on)} />
            </Block>
          )}
          {blocks.map((f, i) => <LongField key={f.key} def={f} e={e} held={held} save={save} spaced={i > 0 && blocks[i - 1].group !== f.group} />)}
          {afterText}
          {filled('rationale') && <Reasoning value={e.rationale} start={held.starts('rationale')} onEditing={(on) => held.editing('rationale', on)} onChange={(v) => save('rationale', v)} />}
          {showNotes && <Block label="Notes" className="is-wide" onFocus={() => held.hold('notes')}><Start on={held.starts('notes')} find="textarea"><NotesThread value={e.notes} onChange={(v) => save('notes', v)} /></Start></Block>}
          {filled('urls') && <WebLinks value={e.urls} start={held.starts('urls')} onEditing={(on) => held.editing('urls', on)} onChange={(v) => save('urls', v)} />}
          {links && !linksAside && <Block label="Links">{links}</Block>}
        </div>
        {side && (
          <aside className="sheet-side">
            <span className="sheet-label">Connections</span>
            {links}
            {connections.length > 0 && <ConnectionList groups={connections} of={from ? undefined : id} />}
          </aside>
        )}
      </div>
      {(chips.length > 0 || base.length > 0) && (
        <div className="sheet-more">
          {chips.map((o) => (o.def
            ? <AddChip key={o.key} def={o.def} entityId={id} onChange={(v) => save(o.key, v).catch(() => undefined)} onReveal={() => pick(o)} />
            : <button key={o.key} type="button" className="sheet-add" onClick={() => pick(o)}><Icon name="Plus" size="sm" />{o.label}</button>))}
          {(waiting.length > 0 || base.length > 0) && (
            <Menu label="What to add" width="16rem" items={() => moreItems(waiting, base, pick)}
              trigger={(p) => <button type="button" className="sheet-add" {...p}><Icon name="Plus" size="sm" />{moreLabel}</button>} />
          )}
          {marks.length === 0 && tools}
        </div>
      )}
      {oldNotes > 0 && <Fold label="Resolved notes" count={oldNotes}><NotesThread resolved value={e.notes} onChange={(v) => save('notes', v)} /></Fold>}
      {other.length > 0 && <Fold label="Other data" count={other.length}><OtherData data={other} /></Fold>}
      {shows('review') && <ReviewBanner id={id} />}
    </div>
  );
}
