// What an agent changed in one entry, marked where each field is shown while the Changes switch is on (lib/changes.ts).
// With the switch off every component here renders what it is given, or nothing.

import { useState } from 'react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type { Entity } from '../../shared/types.ts';
import { revertField, useFieldChanges } from '../lib/changes.ts';
import { useBadger, useEntity } from '../lib/store.ts';
import { asRows, asString, cx } from '../lib/util.ts';
import { Menu } from '../ui/Popover.tsx';
import { isRewritten, lookOf } from '../views/review/changed.ts';
import type { FieldChange } from '../views/review/changed.ts';
import { Items, TextDiff, Value } from '../views/review/ChangeView.tsx';
import { diffList } from '../views/review/fields.ts';
import type { Part } from '../views/review/fields.ts';
import { fieldText } from './fieldText.ts';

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

function PartBefore({ change, part, now }: { change: FieldChange; part: Part; now: Entity }): ReactNode {
  const { before } = change;
  const { def } = part;
  const old = part.read(before);
  switch (lookOf(part, before, now)) {
    case 'gone': return <div className="chg-gone rvc-gone"><Value def={def} value={old} /></div>;
    case 'items': return <Items def={def} steps={diffList<unknown>(old as unknown[], part.read(now) as unknown[])} />;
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

/** What a field said before, for right after what it says now. Text on its own is left to ChangedText unless `text` is set. */
export function FieldBefore({ change, now, text }: { change: FieldChange | undefined; now: Entity; text?: boolean }) {
  if (!change || (!text && isRewritten(change, now))) return null;
  return <>{change.parts.map((p) => <PartBefore key={p.key} change={change} part={p} now={now} />)}</>;
}

/**
 * A field that can hold text. Rewritten text reads with its words marked; clicking it brings the editor.
 * The editor stays for as long as it is in use, also when what is typed makes the change come or go.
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
  if (!change || editing || start || busy || !isRewritten(change, now)) return children(start || opened || undefined, mode);
  const open = () => { setOpened(true); mode(true); };
  return (
    <div className="ent-text">
      <div
        className={cx('ent-preview', className)} role="textbox" aria-readonly aria-label={change.label} tabIndex={0}
        onClick={(e: MouseEvent) => { if (!(e.target as Element).closest('a, [data-entity]') && window.getSelection()?.isCollapsed !== false) open(); }}
        onKeyDown={(e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } }}
      >
        <FieldBefore change={change} now={now} text />
      </div>
    </div>
  );
}

/**
 * Changed fields that the page shows in a way of its own: each with its mark and what it was before.
 * `keys`: which ones, all of them when left out.
 */
export function FieldNotes({ id, keys }: { id: string; keys?: readonly string[] }) {
  const now = useEntity(id);
  const changes = useFieldChanges(id);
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
