// One whole entry as something to read: its text, its facts, its reasoning, what it is connected to.
// Everything on it is edited by clicking it. Generated from the schema; used in list rows, views and the drawer.

import { memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Entity, WebRef } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { OnPage, useReviewing } from '../lib/changes.ts';
import { showEntry } from '../lib/home.ts';
import { patchEntity, useEntity, useIndex, useBadger } from '../lib/store.ts';
import { actorLabel, asRows, asString, cx, fullDate, isEmpty, timeAgo } from '../lib/util.ts';
import { visibleBeats } from '../story/appearances.ts';
import { StorySpine } from '../story/StorySpine.tsx';
import { storyModel } from '../story/storyModel.ts';
import { AgentFlag } from '../views/review/AskAgent.tsx';
import { Button, IconButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Popover.tsx';
import type { MenuItem } from '../ui/Popover.tsx';
import { fieldChanges } from '../views/review/changed.ts';
import type { FieldChange } from '../views/review/changed.ts';
import { ChangedText, ChangeMark, FieldBefore, FieldNotes } from './Changes.tsx';
import { ConnectionList } from './Connections.tsx';
import type { Reveal } from './Connections.tsx';
import { EntityActions } from './EntityActions.tsx';
import { EntityChip, StatusSelect } from './EntityChip.tsx';
import { RefsField } from './EntityPicker.tsx';
import { HistoryPanel } from './HistoryPanel.tsx';
import { TagsEditor } from './FieldEditor.tsx';
import { ImageStrip } from './ImageStrip.tsx';
import { PickContext, usePick } from './inPlace.ts';
import { LinksEditor, safeHref, UrlList } from './Links.tsx';
import { Markdown } from './Markdown.tsx';
import { MarkdownEditor } from './MarkdownEditor.tsx';
import { Neighbourhood } from './Neighbourhood.tsx';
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
   * A small sheet can also leave out 'picture' (the drawing of the entries around this one, which goes with the
   * connections) and 'history' (the list of changes and who made the entry, at the foot).
   */
  omit?: string[];
  /** Connected entries that the host lists itself, text included. Keep the array stable. */
  listed?: string[];
  /** Set when this sheet is open under the connections of another entry: that entry is left out, and the connections here do not open further. */
  from?: string;
  /** Of the fields in `omit`: those whose changes the host marks itself, where it shows them. Keep the array stable. */
  marked?: readonly string[];
  /** Goes between the written text and what follows it (reasoning, notes, web links). */
  afterText?: ReactNode;
  /** Tighter spacing, for use inside a row. */
  dense?: boolean;
}

const NOTHING: string[] = [];
const NO_CHANGES: ReadonlyMap<string, FieldChange> = new Map();
/** How many empty fields are offered by name; the rest wait under "More". */
const MAX_CHIPS = 4;

/** Read-first, click-to-edit rendering of one whole entry. Only what is filled in is shown. */
export const EntitySheet = memo(function EntitySheet({ id, omit = NOTHING, listed = NOTHING, ...rest }: EntitySheetProps) {
  const e = useEntity(id);
  return e && COLLECTION_BY_KEY[e.type] ? <Sheet key={id} e={e} omit={omit} listed={listed} {...rest} /> : null;
});

/** For `omit`: everything except one field of the collection. */
export const omitAllBut = (type: CollectionKey, key: string): string[] =>
  [...BASE_KEYS, 'story', 'connections', 'picture', 'history', 'review', 'other', 'menu', ...COLLECTION_BY_KEY[type].fields.map((f) => f.key)].filter((k) => k !== key);

function Block({ label, mark, tools, children, className, onFocus }: { label?: ReactNode; /** Beside the label: that it changed. */ mark?: ReactNode; tools?: ReactNode; children: ReactNode; className?: string; onFocus?: () => void }) {
  return (
    <section className={cx('sheet-block', className)} onFocus={onFocus}>
      {(label || tools) && <div className="sheet-block-head">{label && <span className="sheet-label">{label}</span>}{mark}{tools}</div>}
      {children}
    </section>
  );
}

/** Removed, and nobody is filling it in again: only what it said is shown. */
const isGone = (change: FieldChange | undefined, held: Held): change is FieldChange => change?.op === 'removed' && !held.has(change.key);

/** Something seldom needed, closed until asked for. `note` stays readable beside the label. */
function Fold({ label, count, note, children }: { label: string; count?: number; note?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="sheet-fold">
      <div className="sheet-fold-top">
        <button type="button" className="sheet-add" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="ChevronRight" size="sm" />{label}{count !== undefined && <span>{count}</span>}</button>
        {note}
      </div>
      <Slide open={open}><div className="sheet-fold-body">{children}</div></Slide>
    </div>
  );
}

/** Who made the entry and who last changed it. Either may be missing in a file written by hand. */
function Stamp({ e }: { e: Entity }) {
  if (!e.createdAt && !e.updatedAt) return null;
  return (
    <span className="meta sheet-stamp">
      {!!e.createdAt && <span title={fullDate(e.createdAt)}>Created {timeAgo(e.createdAt)} by {actorLabel(e.createdBy)}</span>}
      {!!e.updatedAt && <span title={fullDate(e.updatedAt)}>Edited {timeAgo(e.updatedAt)} by {actorLabel(e.updatedBy)}</span>}
    </span>
  );
}

/** Says that a field without a label of its own changed; stands right above it. */
function ChangeHead({ id, change, label = change?.label }: { id: string; change: FieldChange | undefined; label?: string }) {
  return change ? <div className="sheet-block-head chg-head"><span className="sheet-label">{label}</span><ChangeMark id={id} change={change} /></div> : null;
}

/** A long value: quiet label, then the text, bullets or rows. */
function LongField({ def, e, held, change, save, spaced }: { def: FieldDef; e: Entity; held: Held; change: FieldChange | undefined; save: (key: string, value: unknown) => Promise<unknown>; spaced: boolean }) {
  // Lists save blank rows while they are being written, so the block must not leave when it looks empty.
  const keep = def.type === 'longtext' || def.type === 'text' ? undefined : () => held.hold(def.key);
  return (
    <Block label={def.label} mark={change && <ChangeMark id={e.id} change={change} />} className={cx(`is-${def.type}`, spaced && 'is-spaced')} onFocus={keep}>
      {!isGone(change, held) && (
        <ChangedText change={change} now={e} start={held.starts(def.key)} busy={held.has(def.key)} onEditing={(on) => held.editing(def.key, on)}>
          {(start, onEditing) => <SheetValue def={def} value={e[def.key]} entityId={e.id} start={start} onChange={(v) => save(def.key, v)} onEditing={onEditing} />}
        </ChangedText>
      )}
      <FieldBefore change={change} now={e} />
    </Block>
  );
}

/** The reasoning reads as a short chain; clicking it opens the full chain editor in its place. */
function Reasoning({ value, onChange, start, onEditing, mark, before }: { mark?: ReactNode; before?: ReactNode; value: unknown; onChange: (v: unknown) => Promise<unknown>; start: boolean; onEditing: (on: boolean) => void }) {
  const [editing, set] = useState(start);
  const setEditing = (on: boolean) => { set(on); onEditing(on); };
  return (
    <Block label="Reasoning" mark={mark} className="is-wide" tools={(
      editing ? <Button size="sm" variant="ghost" icon="Check" onClick={() => setEditing(false)}>Done</Button>
        : <IconButton icon="Pencil" size="sm" label="Edit reasoning" className="ent-quiet" onClick={() => setEditing(true)} />
    )}>
      {editing ? <RationaleEditor value={value} onChange={onChange} /> : (
        <div className="sheet-click" onClick={(ev) => {
          if (window.getSelection()?.isCollapsed === false || (ev.target as Element).closest('a, button, [data-entity]')) return;
          setEditing(true);
        }}><RationaleView value={value} /></div>
      )}
      {before}
    </Block>
  );
}

function WebLinks({ value, onChange, start, onEditing, mark, before }: { mark?: ReactNode; before?: ReactNode; value: unknown; onChange: (v: unknown) => Promise<unknown>; start: boolean; onEditing: (on: boolean) => void }) {
  const [editing, set] = useState(start);
  const setEditing = (on: boolean) => { set(on); onEditing(on); };
  return (
    <Block label="Web links" mark={mark} tools={(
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
      {before}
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

function Sheet({ e, omit, listed, marked = NOTHING, from, afterText, dense }: Omit<EntitySheetProps, 'id'> & { e: Entity; omit: string[]; listed: string[] }) {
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
    const last = places.current.get(f.key);
    if (last !== undefined && held.has(f.key)) return last;
    const now = isFact(f, gone(f.key) ? change(f.key)?.before[f.key] : e[f.key]);
    places.current.set(f.key, now);
    return now;
  };
  // What agents changed. Nothing in here while the Changes switch is off.
  // "Show changes" on the review line marks them for this entry alone, in the same places as the Changes switch does.
  const reviewing = useReviewing();
  const [showing, setShowing] = useState(false);
  const toggleShowing = useCallback(() => setShowing((was) => !was), []);
  const changes = useBadger((s) => (reviewing || showing ? fieldChanges(s.review[id], s.entities[id]) : NO_CHANGES));
  const change = (key: string) => changes.get(key);
  const gone = (key: string) => shows(key) && isGone(change(key), held);
  const mark = (key: string) => { const c = change(key); return c && <ChangeMark id={id} change={c} />; };
  const before = (key: string) => <FieldBefore change={change(key)} now={e} />;
  // Links, notes and web links have editors of their own, so what changed in them is listed under them.
  const listBefore = (key: string) => <FieldBefore change={change(key)} now={e} text />;
  const removed = (key: string, label: string) => gone(key) && <Block label={label} mark={mark(key)}>{before(key)}</Block>;

  const present = fields.filter((f) => filled(f.key) || gone(f.key));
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
  // A sheet opened under another entry's connections stays short: it has neither the picture nor the history.
  const picture = !from && !skip.has('picture') && !skip.has('connections');
  const history = !from && !skip.has('history');

  // On a page, the name of another entry opens that entry among the connections listed here, where it can be read
  // without the side panel. A sheet without that list of its own leaves the click to whatever is around it.
  const onPage = useContext(OnPage);
  const outer = usePick();
  const own = onPage && !from && !skip.has('connections');
  const [asked, setAsked] = useState<Reveal | null>(null);
  const listedHere = useMemo(() => new Set(connections.flatMap((g) => g.items.map((c) => c.id))), [connections]);
  const openHere = useCallback((other: string) => {
    if (other === id) return;
    if (listedHere.has(other)) { setAsked((was) => ({ id: other, n: (was?.n ?? 0) + 1 })); return; }
    // Not listed here: the page around the sheet may have a place for it, or else it is shown on its own page.
    (outer ?? showEntry)(other);
  }, [id, listedHere, outer]);
  // Asked once: a row that comes back later, after the data changed, must not open and scroll by itself.
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(null), 600);
    return () => clearTimeout(t);
  }, [asked]);
  const go = own ? openHere : outer;
  // A dot on the story line stands for a whole beat. What is connected may be a moment inside it.
  const onBeat = useMemo(() => (go ? (beat: string) => {
    const { index: now, activeBranch } = useBadger.getState();
    const inside = own && !listedHere.has(beat) ? beats.find((b) => listedHere.has(b) && storyModel(now, activeBranch).topOf.get(b) === beat) : undefined;
    go(inside ?? beat);
  } : undefined), [go, own, listedHere, beats]);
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

  // Changes without a place of their own in the sheet: of fields that are on the page right above it, and of what is not laid out at all.
  const inSheet = (key: string): boolean => {
    if (key === 'links') return showLinks;
    if (key === 'notes') return showNotes || gone('notes');
    if (key === 'branches' && type === 'branches') return false;
    return shows(key) && ((BASE_KEYS as readonly string[]).includes(key) || fields.some((f) => f.key === key));
  };
  const apart = [...changes.keys()].filter((key) => !inSheet(key));
  // What the host marks itself only shows while the switch is on; asked for here, those changes are listed here.
  const above = shows('review') ? apart.filter((key) => skip.has(key) && !(reviewing && marked.includes(key))) : NOTHING;
  const below = shows('other') ? apart.filter((key) => !skip.has(key)) : NOTHING;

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
      {listBefore('links')}
    </div>
  );

  return (
    <PickContext.Provider value={go}>
      <div className={cx('sheet', dense && 'is-dense')} ref={setRoot} data-hue={def.hue}>
        <div className={cx('sheet-cols', side && 'has-side')}>
          <div className="sheet-main">
            {above.length > 0 && <FieldNotes id={id} keys={above} changes={changes} />}
            {shows('name') && <ChangeHead id={id} change={change('name')} />}
            {shows('name') && (
              <ChangedText change={change('name')} now={e} busy={held.has('name')} onEditing={(on) => held.editing('name', on)} className="title">
                {(start, onEditing) => <MarkdownEditor singleLine value={e.name} className="title" label="Name" placeholder="Name" autoFocus={start} onEditingChange={onEditing} onChange={(v) => (v.trim() ? save('name', v.trim()) : undefined)} />}
              </ChangedText>
            )}
            {marks.length > 0 && (
              <div className="sheet-facts">
                {marks.includes('status') && <span className="sheet-fact"><StatusSelect status={e.status} onChange={(s) => { void save('status', s).catch(() => undefined); }} />{mark('status')}{before('status')}</span>}
                {marks.includes('branches') && <span className="sheet-fact"><Start on={held.starts('branches')} find="button" press onLeave={leave('branches')}><RefsField to={['branches']} value={e.branches} onChange={(v) => { void save('branches', v).catch(() => undefined); }} /></Start>{mark('branches')}{before('branches')}</span>}
                {marks.includes('tags') && <span className="sheet-fact"><Start on={held.starts('tags')} find="input" onLeave={leave('tags')}><TagsEditor value={e.tags} onChange={(v) => save('tags', v)} /></Start>{mark('tags')}{before('tags')}</span>}
                {tools}
              </div>
            )}
            {type !== 'branches' && removed('branches', 'Branches')}
            {removed('tags', 'Tags')}
            {filled('summary') && <ChangeHead id={id} change={change('summary')} />}
            {filled('summary') && (
              <ChangedText change={change('summary')} now={e} start={held.starts('summary')} busy={held.has('summary')} onEditing={(on) => held.editing('summary', on)} className="sheet-lead">
                {(start, onEditing) => (
                  <MarkdownEditor value={e.summary} className="sheet-lead" label={summaryLabel} placeholder={summaryLabel} autoFocus={start}
                    onChange={(v) => save('summary', v.trim() ? v : undefined)} onEditingChange={onEditing} />
                )}
              </ChangedText>
            )}
            {removed('summary', summaryLabel)}
            {/* The line is left out where it would be too narrow to name its beats: under another entry's connections, and in a narrow sheet. */}
            {!from && (type === 'beats' && shows('story')
              ? <div className="sheet-story"><StorySpine size="md" selected={id} onPick={onBeat} /></div>
              : beats.length > 0 && <div className="sheet-story"><StorySpine size="md" highlight={beats} onPick={onBeat} /></div>)}
            {beats.length > 0 && !(type === 'beats' && shows('story')) && (
              <div className={cx('row wrap gap-1', !from && 'sheet-story-names')}>
                <span className="sheet-label">In the story</span>
                {beats.map((b) => <EntityChip key={b} id={b} />)}
              </div>
            )}
            {shows('images') && <ChangeHead id={id} change={change('images')} />}
            {shows('images') && (
              <div className={cx('sheet-images', !hasImages && !held.has('images') && 'is-none')}>
                <Start on={held.starts('images')} find="button"><ImageStrip value={images} onChange={(v) => save('images', v)} dropArea={root} /></Start>
              </div>
            )}
            {shows('images') && before('images')}
            {facts.length > 0 && (
              <div className="sheet-facts">
                {facts.map((f) => (
                  <span key={f.key} className="sheet-fact">
                    {(f.type !== 'bool' || gone(f.key)) && <span className="sheet-label">{f.label}</span>}
                    {mark(f.key)}
                    {!gone(f.key) && (
                      <ChangedText change={change(f.key)} now={e} start={held.starts(f.key)} busy={held.has(f.key)} onEditing={(on) => held.editing(f.key, on)}>
                        {(start, onEditing) => <SheetValue def={f} value={e[f.key]} entityId={id} start={start} onChange={(v) => save(f.key, v)} onEditing={onEditing} />}
                      </ChangedText>
                    )}
                    {before(f.key)}
                  </span>
                ))}
              </div>
            )}
            {filled('body') && (
              <Block className="is-longtext" label={bodyLabel} mark={mark('body')}>
                <ChangedText change={change('body')} now={e} start={held.starts('body')} busy={held.has('body')} onEditing={(on) => held.editing('body', on)}>
                  {(start, onEditing) => (
                    <MarkdownEditor value={e.body} label={bodyLabel} placeholder={bodyLabel} autoFocus={start}
                      onChange={(v) => save('body', v.trim() ? v : undefined)} onEditingChange={onEditing} />
                  )}
                </ChangedText>
              </Block>
            )}
            {removed('body', bodyLabel)}
            {blocks.map((f, i) => <LongField key={f.key} def={f} e={e} held={held} change={change(f.key)} save={save} spaced={i > 0 && blocks[i - 1].group !== f.group} />)}
            {afterText}
            {filled('rationale') && <Reasoning value={e.rationale} start={held.starts('rationale')} onEditing={(on) => held.editing('rationale', on)} onChange={(v) => save('rationale', v)} mark={mark('rationale')} before={change('rationale') && <FieldBefore change={change('rationale')} now={e} text />} />}
            {removed('rationale', 'Reasoning')}
            {showNotes && <Block label="Notes" mark={mark('notes')} className="is-wide" onFocus={() => held.hold('notes')}><Start on={held.starts('notes')} find="textarea"><NotesThread value={e.notes} onChange={(v) => save('notes', v)} /></Start>{listBefore('notes')}</Block>}
            {!showNotes && removed('notes', 'Notes')}
            {filled('urls') && <WebLinks value={e.urls} start={held.starts('urls')} onEditing={(on) => held.editing('urls', on)} onChange={(v) => save('urls', v)} mark={mark('urls')} before={listBefore('urls')} />}
            {removed('urls', 'Web links')}
            {links && !linksAside && <Block label="Links" mark={mark('links')}>{links}</Block>}
            {below.length > 0 && <FieldNotes id={id} keys={below} changes={changes} />}
            {/* Many sheets can be open on one page, so the picture is only drawn for those on screen. */}
            {picture && <Neighbourhood id={id} whenSeen />}
          </div>
          {side && (
            <aside className="sheet-side">
              <span className="sheet-label">Connections</span>
              {linksAside && <ChangeHead id={id} change={change('links')} />}
              {links}
              {connections.length > 0 && <ConnectionList groups={connections} of={from ? undefined : id} reveal={asked} />}
            </aside>
          )}
          {/* What follows the content stays under it, however long the connections beside it are. */}
          <div className="sheet-foot">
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
            {history && <Fold label="History" note={<Stamp e={e} />}><HistoryPanel id={id} /></Fold>}
            {shows('review') && <ReviewBanner id={id} marks={reviewing ? 'always' : { shown: showing, toggle: toggleShowing }} />}
          </div>
        </div>
      </div>
    </PickContext.Provider>
  );
}
