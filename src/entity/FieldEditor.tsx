// One control per schema field type, picked from a FieldDef. Everything autosaves through onChange.

import { useMemo, useRef, useState } from 'react';
import type { FocusEvent } from 'react';
import type { FieldDef } from '../../shared/schema.ts';
import type { SaveResult } from '../lib/drafts.ts';
import { useDraft, useRows } from '../lib/drafts.ts';
import { useReorder } from '../lib/reorder.ts';
import { useIndex } from '../lib/store.ts';
import { asNumber, asRows, asString, asStrings, cx } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon } from '../ui/Icon.tsx';
import { OptionSelect, Toggle, useFieldId } from '../ui/Inputs.tsx';
import { RefField, RefsField } from './EntityPicker.tsx';
import { DraftNotice, MarkdownEditor } from './MarkdownEditor.tsx';
import { SuggestInput } from './SuggestInput.tsx';

export interface FieldEditorProps {
  def: FieldDef;
  value: unknown;
  /** Receives the new value; undefined means "now empty" (remove the key). Return the save promise. */
  onChange: (value: unknown) => SaveResult;
  /** Id of the entity being edited, so it is not offered as its own reference. */
  entityId?: string;
  /** Overrides def.help as the placeholder. */
  placeholder?: string;
  onEditingChange?: (editing: boolean) => void;
}

/** The editor for any FieldDef type. Tolerates values of the wrong type. */
export function FieldEditor({ def, value, onChange, entityId, placeholder, onEditingChange }: FieldEditorProps) {
  const exclude = useMemo(() => (entityId ? [entityId] : undefined), [entityId]);
  const hint = placeholder ?? def.help;
  const text = (v: string) => onChange(v.trim() ? v : undefined);
  const array = (v: unknown[]) => onChange(v.length ? v : undefined);
  switch (def.type) {
    case 'text':
      return <MarkdownEditor singleLine value={value} onChange={text} placeholder={hint ?? 'Add…'} label={def.label} onEditingChange={onEditingChange} />;
    case 'longtext':
      return <MarkdownEditor value={value} onChange={text} placeholder={hint ?? 'Write…'} label={def.label} onEditingChange={onEditingChange} />;
    case 'select':
      return <OptionSelect value={asString(value) || undefined} options={def.options ?? []} onChange={onChange} label={def.label} placeholder={placeholder ?? 'Choose…'} />;
    case 'number':
      return <NumberEditor value={value} onChange={onChange} label={def.label} />;
    case 'bool':
      return <Toggle checked={value === true} onChange={(v) => { void onChange(v || undefined); }} />;
    case 'tags':
      return <TagsEditor value={value} onChange={array} label={def.label} />;
    case 'list':
      return <ListEditor value={value} onChange={array} placeholder={hint} label={def.label} />;
    case 'ref':
      return <RefField to={def.to} value={value} onChange={onChange} exclude={exclude} placeholder={placeholder} />;
    case 'refs':
      return <RefsField to={def.to} value={value} onChange={array} exclude={exclude} placeholder={placeholder} />;
    case 'objects':
      return <ObjectsEditor def={def} value={value} onChange={array} entityId={entityId} />;
    default:
      return <span className="meta">{asString(value) || JSON.stringify(value)}</span>;
  }
}

function NumberEditor({ value, onChange, label }: { value: unknown; onChange: (v: number | undefined) => SaveResult; label: string }) {
  const fieldId = useFieldId();
  const draft = useDraft(asString(value), (v) => {
    const n = asNumber(v);
    return n === undefined && v.trim() ? undefined : onChange(n);
  });
  return (
    <>
      <input id={fieldId} type="number" step="any" className="ui-input ent-number" value={draft.value} placeholder="–" aria-label={label} onChange={(e) => draft.set(e.target.value)} onBlur={draft.flush}
        onKeyDown={(e) => { if (e.key === 'Enter') draft.flush(); }} />
      <DraftNotice draft={draft} />
    </>
  );
}

/** Free-form tags as chips. Enter or comma adds; Backspace removes the last one. Suggests tags already in use. */
export function TagsEditor({ value, onChange, label = 'Tags', placeholder = 'Add tag' }: { value: unknown; onChange: (tags: string[]) => SaveResult; label?: string; placeholder?: string }) {
  const tags = asStrings(value);
  const [text, setText] = useState('');
  const index = useIndex();
  const known = useMemo(() => {
    const count = new Map<string, number>();
    for (const e of index.byId.values()) for (const t of asStrings(e.tags)) count.set(t, (count.get(t) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  }, [index]);
  const add = (raw: string) => {
    const fresh = raw.split(',').map((t) => t.trim()).filter((t) => t && !tags.includes(t));
    setText('');
    if (fresh.length) void onChange([...tags, ...new Set(fresh)]);
  };
  return (
    <div className="row wrap gap-1">
      {tags.map((t) => <Chip key={t} outline onRemove={() => { void onChange(tags.filter((x) => x !== t)); }} removeLabel={`Remove tag ${t}`}>{t}</Chip>)}
      <SuggestInput
        value={text} label={label} placeholder={placeholder} suggestions={known.filter((t) => !tags.includes(t))}
        onChange={(v) => (v.includes(',') ? add(v) : setText(v))} onCommit={add} onBlur={() => add(text)}
        onKeyDown={(e) => { if (e.key === 'Backspace' && !text && tags.length) void onChange(tags.slice(0, -1)); }}
      />
    </div>
  );
}

/** Editable bullets: Enter adds, Backspace on an empty one removes, drag or arrow keys reorder. */
export function ListEditor({ value, onChange, placeholder, label }: { value: unknown; onChange: (items: string[]) => SaveResult; placeholder?: string; label?: string }) {
  const list = useRows(asStrings(value), onChange);
  const drag = useReorder(list.move, list.rows.length);
  const [focus, setFocus] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const addAt = (i: number) => { void list.insert(i, ''); setFocus(list.keys[i]); };
  // Blank bullets are allowed while writing and tidied away when leaving the list.
  const onLeave = (e: FocusEvent) => {
    if (box.current?.contains(e.relatedTarget as Node | null)) return;
    requestAnimationFrame(() => {
      const el = box.current;
      if (!el || el.contains(document.activeElement)) return;
      const rows = latest.current;
      if (rows.some((x) => !x.trim())) void onChange(rows.filter((x) => x.trim()));
    });
  };
  const latest = useRef(list.rows);
  latest.current = list.rows;
  if (list.rows.length === 0) {
    return <button type="button" className="ent-preview is-empty ent-add-first" onClick={() => addAt(0)}>{placeholder ?? `Add ${label?.toLowerCase() ?? 'an item'}…`}</button>;
  }
  return (
    <div ref={box} className="ent-list" onBlur={onLeave}>
      {list.rows.map((item, i) => {
        const key = list.keys[i];
        return (
        <div key={key} className="ent-list-row" {...drag.row(i)}>
          <button type="button" className="ent-grip" {...drag.handle(i)}><Icon name="GripVertical" size="sm" /></button>
          <span className="ent-bullet" aria-hidden />
          <div className="grow">
            <MarkdownEditor
              singleLine value={item} placeholder="…" label={`${label ?? 'Item'} ${i + 1}`} autoFocus={focus === key}
              onChange={(v) => list.update(list.at(key), v)} onSubmit={() => addAt(i + 1)}
              onDeleteEmpty={() => { setFocus(list.keys[i - 1] ?? null); void list.remove(i); }}
            />
          </div>
          <IconButton icon="X" size="sm" label="Remove" className="ent-quiet" onClick={() => { void list.remove(i); }} />
        </div>
        );
      })}
      <Button variant="ghost" size="sm" icon="Plus" className="ent-add" onClick={() => addAt(list.rows.length)}>Add</Button>
    </div>
  );
}

const SHORT: FieldDef['type'][] = ['ref', 'refs', 'select', 'number', 'bool', 'tags'];

type Row = Record<string, unknown>;

/** Repeating rows of sub-fields: short ones on one line, text underneath. Add, remove, reorder. */
export function ObjectsEditor({ def, value, onChange, entityId, addLabel }: { def: FieldDef; value: unknown; onChange: (rows: Row[]) => SaveResult; entityId?: string; addLabel?: string }) {
  const list = useRows(asRows<Row>(value), onChange);
  const drag = useReorder(list.move, list.rows.length);
  const fields = def.fields ?? [];
  const short = fields.filter((f) => SHORT.includes(f.type));
  const long = fields.filter((f) => !SHORT.includes(f.type));
  const setCell = (rowKey: string, key: string) => (v: unknown) => list.update(list.at(rowKey), (row) => {
    const next = { ...row };
    if (v === undefined) delete next[key];
    else next[key] = v;
    return next;
  });
  const label = addLabel ?? `Add ${def.label.toLowerCase()}`;
  return (
    <div className="ent-rows">
      {list.rows.map((row, i) => (
        <div key={list.keys[i]} className="ent-rowcard" {...drag.row(i)}>
          <button type="button" className="ent-grip" {...drag.handle(i)}><Icon name="GripVertical" size="sm" /></button>
          <div className="grow stack gap-1">
            {short.length > 0 && (
              <div className="row wrap gap-2">
                {short.map((f) => (
                  <span key={f.key} className="row gap-1">
                    {(f.type === 'number' || f.type === 'bool') && <span className="label">{f.label}</span>}
                    <FieldEditor def={f} value={row[f.key]} onChange={setCell(list.keys[i], f.key)} entityId={entityId} placeholder={`${f.label}…`} />
                  </span>
                ))}
              </div>
            )}
            {long.map((f) => (
              <div key={f.key} className="ent-cell">
                <span className="label">{f.label}</span>
                <FieldEditor def={f} value={row[f.key]} onChange={setCell(list.keys[i], f.key)} entityId={entityId} placeholder={f.help ?? '…'} />
              </div>
            ))}
          </div>
          <IconButton icon="X" size="sm" label="Remove" className="ent-quiet" onClick={() => { void list.remove(i); }} />
        </div>
      ))}
      <Button variant="ghost" size="sm" icon="Plus" className={cx('ent-add', list.rows.length === 0 && 'is-first')} onClick={() => { void list.insert(list.rows.length, {}); }}>{label}</Button>
    </div>
  );
}
