// Small pieces shared by the layouts of a list page.

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { CollectionDef } from '../../../shared/schema.ts';
import { EntitySheet } from '../../entity/index.ts';
import { useFieldChanges, useReviewing } from '../../lib/changes.ts';
import { createEntity, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { useChangedInside } from '../../story/changedInside.ts';
import { Icon } from '../../ui/index.ts';
import { countOf } from './query.ts';
import type { RowInfo } from './rowInfo.ts';

/** Where a click belongs to what is under it and must not open or close the row around it. */
export const INTERACTIVE = 'button, a, input, textarea, select, .ent-text, .slide, [data-entity], [role="textbox"], .ui-popover, .ui-overlay';

/** Text with the searched words marked. */
export function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length || !text) return <>{text}</>;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})`, 'gi');
  // With one capture group, split() puts the matches at the odd positions.
  return <>{text.split(pattern).map((part, i) => (i % 2 ? <mark key={i} className="lst-hit">{part}</mark> : part))}</>;
}

/** Selection box. A button rather than an input so that shift-click can be read. */
export function Check({ checked, name, onToggle }: { checked: boolean; name: string; onToggle: (shift: boolean) => void }) {
  return (
    <button
      type="button" role="checkbox" aria-checked={checked} aria-label={`Select ${name}`} className="lst-check"
      onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
      onClick={(e) => { e.stopPropagation(); onToggle(e.shiftKey); }}
    ><span className="lst-checkbox">{checked && <Icon name="Check" size="sm" />}</span></button>
  );
}

/** How many changed fields a closed row names before it only counts the rest. */
const MAX_CHANGED = 3;

/** After the "Changed" chip of a row that is not open: which fields changed. Nothing while the Changes switch is off. */
export function ChangedFields({ id }: { id: string }) {
  const labels = [...useFieldChanges(id).values()].map((c) => c.label);
  if (!labels.length) return null;
  return <span className="meta lst-changed" title={labels.join(', ')}>{labels.slice(0, MAX_CHANGED).join(', ')}{labels.length > MAX_CHANGED && ` +${labels.length - MAX_CHANGED}`}</span>;
}

/** "2 changed inside": why a beat that did not change itself stands among those that did. Nothing while the Changes switch is off. */
export function ChangedInside({ id }: { id: string }) {
  const count = useChangedInside(id);
  return useReviewing() && count > 0 ? <span className="meta lst-changed">{count} changed inside</span> : null;
}

const MAX_PILLS = 6;

/** Opens the list behind a pill: of one collection or, with null, of all. `except` are the entries the pills leave out. */
export type PickLinks = (anchor: HTMLElement, id: string, type: CollectionKey | null, except?: ReadonlySet<string>) => void;

/** The name of the one entry behind a pill. A part of its own, so that only a pill with a name follows that entry. */
function PillName({ id }: { id: string }) {
  return <span className="truncate">{asString(useEntity(id)?.name) || id}</span>;
}

/**
 * What an entry is connected to: by name where a collection has one entry, counted in words where it has more.
 * `hidden` are the entries the row already names elsewhere; they are left out here and in the list behind a pill.
 */
export function LinkPills({ id, info, hidden, onPick }: { id: string; info: RowInfo; hidden?: ReadonlySet<string>; onPick: PickLinks }) {
  const links = hidden?.size ? info.links.map((l) => ({ type: l.type, ids: l.ids.filter((x) => !hidden.has(x)) })).filter((l) => l.ids.length) : info.links;
  if (!links.length) return null;
  const shown = links.length > MAX_PILLS ? links.slice(0, MAX_PILLS - 1) : links;
  return (
    <span className="lst-pills">
      {shown.map(({ type, ids }) => {
        const def = COLLECTION_BY_KEY[type];
        return (
          <button key={type} type="button" className="lst-pill" data-hue={def.hue} aria-haspopup="dialog" title={ids.length === 1 ? def.singular : undefined} onClick={(e) => { e.stopPropagation(); onPick(e.currentTarget, id, type, hidden); }}>
            <Icon name={def.icon} size="sm" />{ids.length === 1 ? <PillName id={ids[0]} /> : countOf(def, ids.length)}
          </button>
        );
      })}
      {shown.length < links.length && (
        <button type="button" className="lst-pill" data-hue="slate" aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); onPick(e.currentTarget, id, null, hidden); }}>
          {links.slice(shown.length).reduce((n, x) => n + x.ids.length, 0)} more
        </button>
      )}
    </span>
  );
}

/** The full content of an entry, put on the page only when it is near the visible part of it. */
export function LazySheet({ id, omit, listed = '' }: { id: string; omit: string; /** Connected entries the row names itself, joined like `omit`. */ listed?: string }) {
  const [near, setNear] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const keys = useMemo(() => omit.split('|').filter(Boolean), [omit]);
  const named = useMemo(() => listed.split('|').filter(Boolean), [listed]);
  useLayoutEffect(() => {
    const el = box.current;
    if (near || !el) return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top < window.innerHeight + 400 && bottom > -400) { setNear(true); return; }
    const watcher = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: '400px' });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [near]);
  return near ? <EntitySheet id={id} dense omit={keys} listed={named} /> : <div ref={box} className="lst-pending" />;
}

/**
 * "+ New …" at the end of a list: turns into a name box; Enter adds and stays ready for the next one. With `start` it is
 * the open box alone, for inside an entry or, with `inHead`, in the heading of a group.
 */
export function QuickAdd({ def, preset, onAdded, depth, start, inHead, onClose }: {
  def: CollectionDef; preset: Partial<Entity>; onAdded: (e: Entity) => void; depth?: number; start?: boolean; inHead?: boolean; onClose?: () => void;
}) {
  const [open, setOpen] = useState(!!start);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  // A heading that is stuck to the top of the page is far from where it stands in the list. Taking the focus must not scroll there.
  useLayoutEffect(() => { if (open && inHead) box.current?.focus({ preventScroll: true }); }, [open, inHead]);
  const label = `New ${def.singular.toLowerCase()}`;
  const close = () => { setOpen(false); setName(''); onClose?.(); };
  const add = async () => {
    const text = name.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const made = await createEntity(def.key, { ...preset, name: text });
      setName('');
      onAdded(made);
    } catch { /* the store has shown the error; the name stays in the box */ } finally { setBusy(false); }
  };
  return (
    <div className={cx('lst-add', open && 'is-open', inHead && 'is-inhead')} style={depth ? { paddingLeft: `${2.25 + depth * 1.5}rem` } : undefined}>
      <Icon name="Plus" size="sm" />
      {open ? (
        <input
          ref={box} autoFocus={!inHead} type="text" autoComplete="off" className="ui-input" aria-label={`Name of the ${label.toLowerCase()}`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (!name.trim() && !busy) close(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void add(); }
            else if (e.key === 'Escape') { e.preventDefault(); close(); }
          }}
        />
      ) : <button type="button" onClick={() => setOpen(true)}>{label}</button>}
    </div>
  );
}
