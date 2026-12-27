// What an agent changed in one entry, marked where each field is shown while the Changes switch is on (lib/changes.ts).
// With the switch off every component here renders what it is given, or nothing.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { revertField, useFieldChanges } from '../lib/changes.ts';
import { useBadger, useEntity } from '../lib/store.ts';
import { asRows, asString, cx } from '../lib/util.ts';
import { Menu } from '../ui/Popover.tsx';
import { lookOf } from '../views/review/changed.ts';
import type { FieldChange } from '../views/review/changed.ts';
import { Items, TextDiff, Value } from '../views/review/ChangeView.tsx';
import { blank, diffList } from '../views/review/fields.ts';
import type { Part } from '../views/review/fields.ts';
import { EntityChip } from './EntityChip.tsx';
import { fieldLabel, fieldText } from './fieldText.ts';
import { Markdown } from './Markdown.tsx';

const HUE = { added: 'mint', changed: 'sky', removed: 'coral' } as const;

/** "changed" beside the label of a field. Opens a menu that puts the field back. */
export function ChangeMark({ id, change }: { id: string; change: FieldChange }) {
  return (
    <Menu
      label={`${change.label}, ${change.op}`}
      items={[{ label: `Revert ${change.label.toLowerCase()}`, icon: 'Undo2', onSelect: () => { void revertField(id, change).catch(() => undefined); } }]}
      trigger={(p) => <button type="button" className="chg-mark" data-hue={HUE[change.op]} aria-label={`${change.label} was ${change.op}. Revert…`} {...p}>{change.op}</button>}
    />
  );
}

const find = (id: string): Entity | undefined => useBadger.getState().entities[id];

/**
 * Reads with its changes marked in it: text with its words marked, a list with its items marked.
 * Such a field is shown once, in place of its editor, and nothing is added under it.
 */
export const readsMarked = (change: FieldChange, now: Entity): boolean => change.parts.every((p) => {
  const look = lookOf(p, change.before, now);
  return look === 'diff' || look === 'items';
});

const isList = (change: FieldChange, now: Entity): boolean => change.parts.some((p) => lookOf(p, change.before, now) === 'items');

/** A whole list with what happened to each item marked on it: every item once, a removed one where it used to be. */
function MarkedItems({ def, before, after }: { def: FieldDef; before: unknown[]; after: unknown[] }) {
  const steps = useMemo(() => diffList<unknown>(before, after), [before, after]);
  const row = (v: unknown): ReactNode => (v && typeof v === 'object' ? <Value def={{ ...def, type: 'objects' }} value={[v]} /> : <Markdown text={v} inline />);
  return (
    <div className="rvc-items">
      {steps.map((s, i) => (s.op === 'same'
        ? <div key={i} className="rvc-item is-same"><span className="rvc-mark" /><div className="grow">{row(s.after)}</div></div>
        : <Items key={i} def={def} steps={[s]} />))}
    </div>
  );
}

/** A key the schema has no field for any more. Its value can be anything. */
const isUnknown = (type: CollectionKey, key: string): boolean =>
  key !== 'pos' && !(BASE_KEYS as readonly string[]).includes(key) && !COLLECTION_BY_KEY[type]?.fields.some((f) => f.key === key);

const names = (v: unknown): boolean => typeof v === 'string' && !!find(v);

/** A value nothing describes, as it can be read: an id of an entry as that entry, everything else as plain words. */
function Loose({ value }: { value: unknown }): ReactNode {
  if (typeof value === 'string') return names(value) ? <EntityChip id={value} /> : <span>{value}</span>;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value)) {
    return value.every((v) => v === null || typeof v !== 'object')
      ? <span className="rvc-line">{value.map((v, i) => <Loose key={i} value={v} />)}</span>
      : <div className="rvc-rows">{value.map((v, i) => <div key={i}><Loose value={v} /></div>)}</div>;
  }
  if (value && typeof value === 'object') {
    return (
      <span className="rvc-line">
        {Object.entries(value).filter(([, v]) => !blank(v)).map(([k, v]) => <span key={k} className="rvc-bit"><span className="rvc-key">{fieldLabel(undefined, k)}</span><Loose value={v} /></span>)}
      </span>
    );
  }
  return <span>{String(value ?? '')}</span>;
}

function LooseBefore({ old, cur }: { old: unknown; cur: unknown }) {
  if (blank(cur)) return <div className="chg-gone rvc-gone"><Loose value={old} /></div>;
  if (blank(old)) return <div className="chg-loose"><Loose value={cur} /></div>;
  return <div className="chg-loose"><Loose value={cur} /><span className="chg-was">was</span><span className="chg-was"><Loose value={old} /></span></div>;
}

function PartBefore({ change, part, now, whole }: { change: FieldChange; part: Part; now: Entity; whole?: boolean }): ReactNode {
  const { before } = change;
  const { def } = part;
  const old = part.read(before);
  if (isUnknown(now.type, change.key)) {
    const cur = part.read(now);
    // Plain wording is compared as text, like any other; the rest would otherwise come out as the raw file.
    if (typeof old !== 'string' || typeof cur !== 'string' || names(old) || names(cur)) return <LooseBefore old={old} cur={cur} />;
  }
  switch (lookOf(part, before, now)) {
    case 'gone': return <div className="chg-gone rvc-gone"><Value def={def} value={old} /></div>;
    case 'items': return whole
      ? <MarkedItems def={def} before={old as unknown[]} after={part.read(now) as unknown[]} />
      : <Items def={def} steps={diffList<unknown>(old as unknown[], part.read(now) as unknown[])} />;
    case 'images': {
      const kept = new Set(asRows(part.read(now)).map((x) => asString(x.src)));
      const gone = asRows(old).filter((x) => !kept.has(asString(x.src)));
      return gone.length > 0 && <div className="chg-gone rvc-gone"><Value def={def} value={gone} /></div>;
    }
    case 'was': return <span className="chg-was">was {fieldText(now.type, change.key, old, find)}</span>;
    case 'diff': return <TextDiff before={old} after={part.read(now)} long={def.type === 'longtext'} />;
    default: return null;
  }
}

/**
 * What a field said before, for right after what it says now. Text and lists read with their changes marked in
 * them, which is left to ChangedText unless `text` is set: set it where the field is not inside a ChangedText.
 * `whole`: a list comes with every item, the unchanged ones included, so that it can stand in for the field.
 */
export function FieldBefore({ change, now, text, whole }: { change: FieldChange | undefined; now: Entity; text?: boolean; whole?: boolean }) {
  if (!change || (!text && readsMarked(change, now))) return null;
  return <>{change.parts.map((p) => <PartBefore key={p.key} change={change} part={p} now={now} whole={whole} />)}</>;
}

/** Tells when the control it stands beside has been left: nothing in it has the focus and no picker of its is open. */
function UntilLeft({ onLeave }: { onLeave: () => void }) {
  const mark = useRef<HTMLSpanElement>(null);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    const around = mark.current?.parentElement;
    if (!around) return;
    let entered = false;
    const inUse = () => around.contains(document.activeElement) || !!around.querySelector('[aria-expanded="true"]');
    // Pickers sit in portals and hand focus around, so look at where things stand instead of at blur events.
    const t = setInterval(() => {
      if (!document.hasFocus()) return;
      if (inUse()) entered = true;
      else if (entered) { entered = false; leave.current(); }
    }, 300);
    // A click elsewhere also means it was left, when it never had the focus.
    const down = (e: PointerEvent) => { if (!inUse() && !(e.target instanceof Node && around.contains(e.target))) leave.current(); };
    document.addEventListener('pointerdown', down, true);
    return () => { clearInterval(t); document.removeEventListener('pointerdown', down, true); };
  }, []);
  return <span ref={mark} hidden />;
}

/**
 * A field that can hold text or a list. Rewritten text reads with its words marked and a changed list with its
 * items marked; clicking it brings the editor. The editor stays for as long as it is in use, also when what is
 * typed makes the change come or go. A list has no moment at which typing ends, so its editor goes when it is left.
 */
export function ChangedText({ change, now, start, busy, onEditing, className, children }: {
  change: FieldChange | undefined; now: Entity; start?: boolean; onEditing?: (on: boolean) => void;
  /** What was typed is not saved yet: the editor must not go, because the text is still in it. */
  busy?: boolean;
  /** Text style, as given to the editor. */
  className?: string;
  children: (start: boolean | undefined, onEditing: (on: boolean) => void) => ReactNode;
}) {
  const [editing, setEditing] = useState(!!start);
  const [opened, setOpened] = useState(false);
  const mode = (on: boolean) => { setEditing(on); if (!on) setOpened(false); onEditing?.(on); };
  if (!change || editing || start || busy || !readsMarked(change, now)) {
    // The editor keeps its place among the children whether or not the watcher is there, so it is never built anew.
    return <>{!!change && isList(change, now) && <UntilLeft onLeave={() => mode(false)} />}{children(start || opened || undefined, mode)}</>;
  }
  const open = () => { setOpened(true); mode(true); };
  return (
    <div className="ent-text">
      <div
        className={cx('ent-preview', className)} role="textbox" aria-readonly aria-label={change.label} tabIndex={0}
        onClick={(e: MouseEvent) => { if (!(e.target as Element).closest('a, [data-entity]') && window.getSelection()?.isCollapsed !== false) open(); }}
        onKeyDown={(e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}
        // Reading it is not using it: a host that keeps a field in place once it has the focus must not hear of this.
        onFocus={(e) => e.stopPropagation()}
      >
        <FieldBefore change={change} now={now} text whole />
      </div>
    </div>
  );
}

/**
 * Changed fields that the page shows in a way of its own: each with its mark and what it was before.
 * `keys`: which ones, all of them when left out.
 */
export function FieldNotes({ id, keys, changes: given }: { id: string; keys?: readonly string[]; /** The changes, for a host that has them when the Changes switch is off. */ changes?: ReadonlyMap<string, FieldChange> }) {
  const now = useEntity(id);
  const own = useFieldChanges(id);
  const changes = given ?? own;
  const shown = [...changes.values()].filter((c) => !keys || keys.includes(c.key));
  if (!now || !shown.length) return null;
  return (
    <div className="chg-notes">
      {shown.map((c) => (
        <div key={c.key} className="chg-note">
          <span className="sheet-label">{c.label}</span><ChangeMark id={id} change={c} />
          <FieldBefore change={c} now={now} text />
        </div>
      ))}
    </div>
  );
}
