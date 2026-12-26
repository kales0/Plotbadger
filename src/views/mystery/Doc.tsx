// A few chosen fields of an entry, read as text and edited by clicking them; empty ones wait at the end as
// "+" chips. For a whole entry use EntitySheet; this is for views that lay an entry out in their own way.

import type { ReactNode } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { ChangedText, ChangeMark, FieldBefore, MarkdownEditor } from '../../entity/index.ts';
import { AddChip, SheetValue, storedValue, useHeld } from '../../entity/SheetFields.tsx';
import { useFieldChanges } from '../../lib/changes.ts';
import { patchEntity } from '../../lib/store.ts';
import { asString, cx, isEmpty } from '../../lib/util.ts';
import { IconButton } from '../../ui/index.ts';
import './Doc.css';

/** Schema definitions for the given keys, in that order. "summary" is allowed too. */
export function fieldsOf(e: Entity, keys: string[]): FieldDef[] {
  const def = COLLECTION_BY_KEY[e.type];
  return keys
    .map((k): FieldDef | undefined => (k === 'summary' ? { key: 'summary', label: def?.summaryLabel ?? 'Summary', type: 'longtext' } : def?.fields.find((f) => f.key === k)))
    .filter((f): f is FieldDef => !!f);
}

const LONG: FieldDef['type'][] = ['longtext', 'list', 'objects'];

/** `bare` fields are shown without a label. `extra` sits with the "+" chips. */
export function DocFields({ e, fields, bare = [], extra }: { e: Entity; fields: FieldDef[]; bare?: string[]; extra?: ReactNode }) {
  const held = useHeld();
  const save = (key: string) => (value: unknown) => held.track(key, patchEntity(e.id, { [key]: storedValue(value) }));
  const changes = useFieldChanges(e.id);
  const has = (f: FieldDef) => !isEmpty(e[f.key]) || held.has(f.key);
  // Something an agent removed keeps its place while changes are on show.
  const filled = fields.filter((f) => has(f) || changes.has(f.key));
  const empty = fields.filter((f) => !has(f));
  if (!filled.length && !empty.length && !extra) return null;
  return (
    <div className="doc">
      {filled.map((f) => {
        const change = changes.get(f.key);
        return (
          <div key={f.key} className={cx('doc-field', LONG.includes(f.type) && 'is-long')}>
            {(!bare.includes(f.key) || change) && <span className="doc-label">{f.label}{change && <> <ChangeMark id={e.id} change={change} /></>}</span>}
            <div className="doc-value">
              {has(f) && (
                <ChangedText change={change} now={e} start={held.starts(f.key)} busy={held.has(f.key)} onEditing={(on) => held.editing(f.key, on)}>
                  {(start, onEditing) => <SheetValue def={f} value={e[f.key]} entityId={e.id} start={start} onChange={save(f.key)} onEditing={onEditing} />}
                </ChangedText>
              )}
              <FieldBefore change={change} now={e} />
            </div>
          </div>
        );
      })}
      {(empty.length > 0 || extra) && (
        <div className="doc-adds">
          {empty.map((f) => <AddChip key={f.key} def={f} entityId={e.id} onChange={(v) => { void save(f.key)(v).catch(() => undefined); }} onReveal={() => held.hold(f.key, true)} />)}
          {extra}
        </div>
      )}
    </div>
  );
}

/** Arrow that opens and closes a row. */
export function FoldButton({ open, name, onClick }: { open: boolean; name: string; onClick: () => void }) {
  return <IconButton icon="ChevronRight" size="sm" label={open ? `Close ${name}` : `Open ${name}`} aria-expanded={open} className={cx('doc-chevron', open && 'is-open')} onClick={(ev) => { ev.stopPropagation(); onClick(); }} />;
}

/** Name that becomes an editor on click. A blank name is never saved. */
export function DocName({ e, className = 'head' }: { e: Entity; className?: string }) {
  return <MarkdownEditor key={e.id} singleLine value={asString(e.name)} className={className} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(e.id, { name: v.trim() }) : undefined)} />;
}
