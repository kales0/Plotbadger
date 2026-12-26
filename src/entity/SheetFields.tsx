// Values as they appear in an EntitySheet: they read as text and chips, and each one is edited by clicking it.

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { FieldDef } from '../../shared/schema.ts';
import { matchOption } from '../../shared/options.ts';
import type { SaveResult } from '../lib/drafts.ts';
import { useDraft, useRows } from '../lib/drafts.ts';
import { useReorder } from '../lib/reorder.ts';
import { asNumber, asRows, asString, cx, isEmpty } from '../lib/util.ts';
import { IconButton } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Popover.tsx';
import type { TriggerProps } from '../ui/Popover.tsx';
import { EntityPicker } from './EntityPicker.tsx';
import { FieldEditor } from './FieldEditor.tsx';
import { newOptionLabel, useFieldOptions } from './FieldSelect.tsx';
import { DraftNotice, MarkdownEditor } from './MarkdownEditor.tsx';

// ───────────────────────── which fields stay on screen while empty ─────────────────────────

export interface Held {
  has: (key: string) => boolean;
  /** Keep a field on screen although it is empty; `start` puts the cursor in it. */
  hold: (key: string, start?: boolean) => void;
  starts: (key: string) => boolean;
  /** Pass to the field: true when typing starts, false when it ends. An empty field leaves once it is saved. */
  editing: (key: string, on: boolean) => void;
  /** Wraps a save so that a field with unsaved text never disappears. */
  track: (key: string, result: SaveResult) => Promise<unknown>;
}

/**
 * Text autosaves while it is being typed, so a field can be empty for a moment without being finished
 * with. Fields that are held stay where they are until the user has left them and the save went through.
 */
export function useHeld(initial: string[] = []): Held {
  const [held, setHeld] = useState<ReadonlyMap<string, boolean>>(() => new Map(initial.map((k) => [k, false])));
  const saving = useRef(new Map<string, Promise<unknown>>());
  const active = useRef(new Set<string>());
  return useMemo(() => {
    const hold = (key: string, start = false) => setHeld((m) => (m.has(key) && !start ? m : new Map(m).set(key, start)));
    return {
      has: (key) => held.has(key),
      starts: (key) => held.get(key) === true,
      hold,
      editing: (key, on) => {
        if (on) { active.current.add(key); hold(key); return; }
        active.current.delete(key);
        const leave = () => {
          if (!active.current.has(key)) setHeld((m) => { if (!m.has(key)) return m; const next = new Map(m); next.delete(key); return next; });
        };
        (saving.current.get(key) ?? Promise.resolve()).then(leave, () => undefined);
      },
      track: (key, result) => {
        const p = Promise.resolve(result);
        saving.current.set(key, p);
        p.catch(() => undefined);
        return p;
      },
    };
  }, [held]);
}

// ───────────────────────── one value ─────────────────────────

function NumberValue({ value, onChange, label, start, onEditing }: { value: unknown; onChange: (v: number | undefined) => SaveResult; label: string; start?: boolean; onEditing?: (on: boolean) => void }) {
  const [editing, setEditing] = useState(!!start);
  const draft = useDraft(asString(value), (v) => {
    const n = asNumber(v);
    return n === undefined && v.trim() ? undefined : onChange(n);
  });
  const stop = () => { draft.flush(); setEditing(false); onEditing?.(false); };
  return (
    <>
      {editing ? (
        <input
          type="number" step="any" className="ui-input ent-number" autoFocus aria-label={label} value={draft.value}
          onFocus={(e) => e.target.select()} onChange={(e) => draft.set(e.target.value)} onBlur={stop}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); stop(); } }}
        />
      ) : <button type="button" className="sheet-num" aria-label={`${label}: ${draft.value || 'not set'}`} onClick={() => { setEditing(true); onEditing?.(true); }}>{draft.value || '–'}</button>}
      <DraftNotice draft={draft} />
    </>
  );
}

/**
 * Takes the user straight into a control that was just asked for: `press` clicks the first match (opens its
 * picker, adds its first line), otherwise it is focused. Does nothing until `on`. `onLeave` runs once the
 * control has neither focus nor an open picker, so a field that was not used after all can go away again.
 */
export function Start({ on, find, press, onLeave, children }: { on: boolean; find: string; press?: boolean; onLeave?: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    if (!on) { started.current = false; return; }
    if (!started.current) {
      started.current = true;
      const el = box.current?.querySelector<HTMLElement>(find);
      if (press) el?.click(); else el?.focus();
    }
    if (!leave.current) return;
    // Pickers sit in portals and hand focus around, so look at where things stand instead of at blur events.
    const t = setInterval(() => {
      const el = box.current;
      if (!el || !document.hasFocus() || el.contains(document.activeElement) || el.querySelector('[aria-expanded="true"]')) return;
      clearInterval(t);
      leave.current?.();
    }, 300);
    return () => clearInterval(t);
  }, [on, find, press]);
  return <div ref={box} className="sheet-start">{children}</div>;
}

export interface SheetValueProps {
  def: FieldDef;
  value: unknown;
  /** undefined = now empty. Return the save promise. */
  onChange: (value: unknown) => SaveResult;
  entityId: string;
  /** Begin in editing mode. */
  start?: boolean;
  onEditing?: (on: boolean) => void;
}

/** One schema value: reads as content, edits in place on click. */
export function SheetValue({ def, value, onChange, entityId, start, onEditing }: SheetValueProps) {
  switch (def.type) {
    case 'text':
    case 'longtext':
      return (
        <MarkdownEditor
          singleLine={def.type === 'text'} value={value} autoFocus={start} label={def.label} placeholder={def.help ?? def.label}
          onChange={(v) => onChange(v.trim() ? v : undefined)} onEditingChange={onEditing}
        />
      );
    case 'number': return <NumberValue value={value} onChange={onChange} label={def.label} start={start} onEditing={onEditing} />;
    case 'bool': return <Chip icon="Check" onRemove={() => { void onChange(undefined); }} removeLabel={`${def.label}: turn off`}>{def.label}</Chip>;
    case 'objects': return <SheetRows def={def} value={value} onChange={onChange} entityId={entityId} start={start} />;
    case 'list': return <Start on={!!start} find=".ent-add-first" press><FieldEditor def={def} value={value} onChange={onChange} entityId={entityId} /></Start>;
    default: return (
      <Start on={!!start} find={def.type === 'tags' ? 'input' : 'button'} press={def.type !== 'tags'} onLeave={() => onEditing?.(false)}>
        <FieldEditor def={def} value={value} onChange={onChange} entityId={entityId} placeholder={`${def.label}…`} />
      </Start>
    );
  }
}

// ───────────────────────── "+ Field" chips ─────────────────────────

/** Adds a value to an empty field. Choices and references are picked straight from the chip; the rest reveals an editor. */
export function AddChip({ def, entityId, onChange, onReveal }: { def: FieldDef; entityId: string; onChange: (value: unknown) => SaveResult; onReveal: () => void }) {
  const exclude = useMemo(() => [entityId], [entityId]);
  const options = useFieldOptions(def);
  const chip = (props: Partial<TriggerProps> & { onClick: () => void }) => (
    <button type="button" className="sheet-add" title={def.help} {...props}><Icon name="Plus" size="sm" />{def.label}</button>
  );
  if (def.type === 'select') {
    return (
      <Menu label={def.label} trigger={chip} items={options.map((o) => ({ label: <Chip hue={o.hue}>{o.label}</Chip>, onSelect: () => { void onChange(o.value); } }))}
        create={def.open ? { label: newOptionLabel(def), onCreate: (text) => { void onChange(matchOption(options, text)); } } : undefined} />
    );
  }
  if (def.type === 'ref' || def.type === 'refs') {
    return <EntityPicker to={def.to} value={[]} exclude={exclude} trigger={chip} onChange={(ids) => { if (ids[0]) void onChange(def.type === 'ref' ? ids[0] : [ids[0]]); }} />;
  }
  if (def.type === 'bool') return chip({ onClick: () => { void onChange(true); } });
  return chip({ onClick: onReveal });
}

// ───────────────────────── rows of small records ─────────────────────────

type Row = Record<string, unknown>;

/** Sub-fields whose meaning is plain from where they stand. */
const SELF_EVIDENT = new Set(['detail', 'note', 'text', 'rel', 'label', 'kind', 'stance', 'response', 'subject']);

/** Rows that happen one after the other: numbered down a line. */
const SEQUENCES = new Set(['steps', 'shots']);
/** In a sequence, text that is read in one breath with the first: a shot is its camera and its movement. */
const BESIDE_LEAD = new Set(['movement']);

function leadOf(fields: FieldDef[]): FieldDef | undefined {
  return fields.find((f) => f.key === 'prompt') ?? fields.find((f) => f.type === 'ref' || f.type === 'text');
}

function SheetRow({ fields, row, onCell, onRemove, entityId, reorder, fresh, ordered }: {
  fields: FieldDef[]; row: Row; onCell: (key: string, value: unknown) => SaveResult; onRemove: () => void; entityId: string;
  reorder: ReturnType<ReturnType<typeof useReorder>['handle']>; fresh: boolean;
  /** One of a sequence. */
  ordered: boolean;
}) {
  const lead = leadOf(fields);
  const besideLead = (f: FieldDef) => ordered && f !== lead && BESIDE_LEAD.has(f.key);
  // A new row opens with the parts that say what it is; everything else is behind its "+".
  const [opening] = useState(() => (isEmpty(row) ? [...fields.filter((f) => f.type === 'select' || besideLead(f)), ...fields.filter((f) => f !== lead && f.type === 'longtext').slice(0, 1)].map((f) => f.key) : []));
  const held = useHeld(opening);
  const filled = (f: FieldDef) => !isEmpty(row[f.key]) || held.has(f.key);
  const cell = (f: FieldDef, start = held.starts(f.key)) => (
    <SheetValue def={f} value={row[f.key]} entityId={entityId} start={start} onEditing={(on) => held.editing(f.key, on)}
      onChange={(v) => held.track(f.key, onCell(f.key, v))} />
  );
  const rest = fields.filter((f) => f !== lead && filled(f));
  const beside = rest.filter(besideLead);
  const inline = rest.filter((f) => f.type !== 'text' && f.type !== 'longtext' && f.type !== 'list');
  const prose = rest.filter((f) => !inline.includes(f) && !beside.includes(f));
  // Under "what we see" a second plain line would not say what it is.
  const plain = (f: FieldDef) => SELF_EVIDENT.has(f.key) && !(ordered && f.key === 'note');
  const missing = fields.filter((f) => f !== lead && !filled(f));
  const showLead = !!lead && (filled(lead) || fresh || rest.length === 0);
  return (
    <>
      <button type="button" className="ent-grip" {...reorder}><Icon name="GripVertical" size="sm" /></button>
      <div className="grow sheet-row-body">
        {(lead || inline.length > 0) && (
          <div className="sheet-row-head">
            {lead && showLead && <div className="sheet-lead-cell">{cell(lead, fresh && lead.type === 'text')}</div>}
            {beside.map((f, i) => (
              <Fragment key={f.key}>
                {(showLead || i > 0) && <span className="faint sheet-dot" aria-hidden>·</span>}
                <div className="sheet-lead-cell">{cell(f)}</div>
              </Fragment>
            ))}
            {inline.map((f) => (
              <span key={f.key} className="sheet-fact">
                {f.type !== 'select' && f.type !== 'bool' && <span className="sheet-label">{f.label}</span>}
                {cell(f)}
              </span>
            ))}
          </div>
        )}
        {prose.map((f) => (
          <div key={f.key} className={cx('sheet-run', plain(f) && 'is-plain')}>
            {!plain(f) && <span className="sheet-label">{f.label}</span>}
            {cell(f)}
          </div>
        ))}
      </div>
      <span className="row sheet-row-tools">
        {missing.length > 0 && (
          <Menu
            label="Add to this" placement="bottom-end" trigger={(p) => <IconButton icon="Plus" size="sm" label="Add a detail" className="ent-quiet" {...p} />}
            items={missing.map((f) => ({ label: f.label, onSelect: () => { if (f.type === 'bool') void onCell(f.key, true); else held.hold(f.key, true); } }))}
          />
        )}
        <IconButton icon="X" size="sm" label="Remove" className="ent-quiet" onClick={onRemove} />
      </span>
    </>
  );
}

/** Repeating records as stacked lines: what it is first, then its chips, then its text. Add, remove and reorder on hover. Steps and shots are numbered down a line. */
export function SheetRows({ def, value, onChange, entityId, start }: { def: FieldDef; value: unknown; onChange: (rows: Row[] | undefined) => SaveResult; entityId: string; start?: boolean }) {
  const list = useRows(asRows<Row>(value), (rows) => onChange(rows.length ? rows : undefined));
  const drag = useReorder(list.move, list.rows.length);
  const [fresh, setFresh] = useState<string | null>(null);
  const fields = def.fields ?? [];
  const ordered = SEQUENCES.has(def.key);
  const add = () => {
    const at = list.rows.length;
    void Promise.resolve(list.insert(at, {})).catch(() => undefined);
    setFresh(list.keys[at]);
  };
  const started = useRef(false);
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    if (list.rows.length === 0) add();
    // Only when first revealed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className={cx('sheet-rows', ordered && 'is-sequence')}>
      {list.rows.map((row, i) => {
        const key = list.keys[i];
        return (
          <div key={key} className="ent-list-row sheet-row" {...drag.row(i)}>
            {ordered && <span className="sheet-step"><span className="sheet-step-number">{i + 1}</span></span>}
            <SheetRow
              fields={fields} row={row} entityId={entityId} fresh={key === fresh} ordered={ordered} reorder={drag.handle(i)}
              onRemove={() => { void Promise.resolve(list.remove(i)).catch(() => undefined); }}
              onCell={(k, v) => list.update(list.at(key), (r) => {
                const next = { ...r };
                if (v === undefined) delete next[k];
                else next[k] = v;
                return next;
              })}
            />
          </div>
        );
      })}
      <button type="button" className="sheet-add ent-add" onClick={add}><Icon name="Plus" size="sm" />Add</button>
    </div>
  );
}

// ───────────────────────── layout decisions ─────────────────────────

/** Text this short sits among the facts; longer text gets a paragraph of its own. */
const SHORT_TEXT = 56;

/** Does this value read as a fact (label and value on one line) or as a block? */
export function isFact(def: FieldDef, value: unknown): boolean {
  if (def.type === 'text') { const t = asString(value); return t.length <= SHORT_TEXT && !t.includes('\n'); }
  return def.type !== 'longtext' && def.type !== 'list' && def.type !== 'objects';
}

/** What is stored for a field: empty values remove the key so the files stay tidy. */
export function storedValue(value: unknown): unknown {
  return value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? null : value;
}
