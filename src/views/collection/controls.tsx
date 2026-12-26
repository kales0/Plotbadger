// Page controls other than filters: sorting, columns, saved views, and actions on a selection.

import { useState } from 'react';
import type { Entity, Hue } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import type { CollectionDef } from '../../../shared/schema.ts';
import { mergeDialog } from '../../entity/index.ts';
import { createEntity, deleteEntity, patchEntity, useIndex } from '../../lib/store.ts';
import { dismissToast, toast, useToasts } from '../../lib/toast.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Button, Chip, confirm, Icon, IconButton, Menu, Popover, Select, TextInput, usePopover } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { columnOptions, countOf, directionLabel, naturalDesc, sortOptions } from './query.ts';
import type { ListState, SavedView, SortKey } from './query.ts';

// ───────────────────────── sorting ─────────────────────────

function SortLine({ label, def, value, onChange, optional }: { label: string; def: CollectionDef; value: SortKey | null; onChange: (v: SortKey | null) => void; optional?: boolean }) {
  const options = sortOptions(def);
  const kind = options.find((o) => o.value === value?.key)?.kind ?? 'text';
  return (
    <div className="lst-sortline">
      <span className="label">{label}</span>
      <Select size="sm" label={label} value={value?.key ?? ''} placeholder={optional ? 'Nothing' : undefined} options={options}
        onChange={(key) => { const o = options.find((x) => x.value === key); onChange(o ? { key, desc: naturalDesc(o.kind) } : null); }} />
      {value && <Button size="sm" icon={value.desc ? 'ArrowDown' : 'ArrowUp'} onClick={() => onChange({ ...value, desc: !value.desc })}>{directionLabel(kind, value.desc)}</Button>}
    </div>
  );
}

export function SortControl({ def, state, onChange }: { def: CollectionDef; state: ListState; onChange: (patch: Partial<ListState>) => void }) {
  const pop = usePopover();
  const current = sortOptions(def).find((o) => o.value === state.sort.key);
  return (
    <>
      <Button size="sm" icon={state.sort.desc ? 'ArrowDown' : 'ArrowUp'} iconEnd="ChevronDown" {...pop.trigger}>{current?.label ?? 'Sort'}</Button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} placement="bottom-end" width="25rem" label="Sort">
        <div className="lst-sortpanel">
          <SortLine label="Sort by" def={def} value={state.sort} onChange={(sort) => { if (sort) onChange({ sort }); }} />
          <SortLine label="Then by" def={def} value={state.then} onChange={(then) => onChange({ then })} optional />
        </div>
      </Popover>
    </>
  );
}

export function ColumnControl({ def, columns, onChange }: { def: CollectionDef; columns: string[]; onChange: (columns: string[] | null) => void }) {
  const all = columnOptions(def);
  return (
    <Menu
      label="Columns" placement="bottom-end" trigger={(p) => <Button size="sm" icon="Columns3" {...p}>Columns</Button>}
      items={[
        ...all.map((o): MenuItem => ({
          label: o.label, checked: columns.includes(o.value), keepOpen: true,
          // Columns keep the order of the list here, whatever order they were switched on in.
          onSelect: () => onChange(all.map((x) => x.value).filter((k) => (k === o.value ? !columns.includes(k) : columns.includes(k)))),
        })),
        'divider',
        { label: 'Usual columns', icon: 'RotateCcw', onSelect: () => onChange(null) },
      ]}
    />
  );
}

// ───────────────────────── saved views ─────────────────────────

function NameForm({ initial = '', action, onSubmit }: { initial?: string; action: string; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const submit = () => { if (name.trim()) onSubmit(name.trim()); };
  return (
    <div className="lst-nameform">
      <TextInput autoFocus value={name} onChange={setName} onEnter={submit} aria-label="Name of the view" placeholder="Name" />
      <Button variant="primary" disabled={!name.trim()} onClick={submit}>{action}</Button>
    </div>
  );
}

export function SaveView({ onSave }: { onSave: (name: string) => void }) {
  const pop = usePopover();
  return (
    <>
      <Button variant="ghost" size="sm" icon="BookMarked" {...pop.trigger}>Save view as…</Button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="19rem" label="Save this view">
        <NameForm action="Save" onSubmit={(name) => { onSave(name); pop.close(); }} />
      </Popover>
    </>
  );
}

function ViewTab({ view, active, changed, onPick, onRename, onUpdate, onRemove }: {
  view: SavedView; active: boolean; changed: boolean; onPick: () => void; onRename: (name: string) => void; onUpdate: () => void; onRemove: () => void;
}) {
  const rename = usePopover();
  return (
    <span className={cx('lst-tab', active && 'is-active')}>
      <button type="button" className="lst-tab-main" aria-pressed={active} ref={rename.trigger.ref} onClick={onPick}>{view.name}{active && changed && <span className="faint"> (changed)</span>}</button>
      {active && (
        <Menu
          label={`View ${view.name}`} trigger={(p) => <IconButton icon="Ellipsis" size="sm" label={`Options for the view ${view.name}`} {...p} />}
          items={[
            ...(changed ? [{ label: 'Save changes to this view', icon: 'Check', onSelect: onUpdate }, { label: 'Undo changes', icon: 'RotateCcw', onSelect: onPick }] : []),
            { label: 'Rename', icon: 'Pencil', onSelect: rename.show },
            { label: 'Remove', icon: 'Trash2', danger: true, onSelect: onRemove },
          ]}
        />
      )}
      <Popover open={rename.open} onClose={rename.close} anchor={rename.anchor} width="19rem" label="Rename the view">
        <NameForm initial={view.name} action="Rename" onSubmit={(name) => { onRename(name); rename.close(); }} />
      </Popover>
    </span>
  );
}

export function ViewTabs({ def, views, active, changed, onPick, onChange, current }: {
  def: CollectionDef; views: SavedView[]; active: string | null; changed: boolean; onPick: (view: SavedView | null) => void; onChange: (views: SavedView[]) => void; current: ListState;
}) {
  return (
    <div className="lst-tabs" role="group" aria-label="Saved views">
      <span className={cx('lst-tab', !active && 'is-active')}><button type="button" className="lst-tab-main" aria-pressed={!active} onClick={() => onPick(null)}>All {def.plural.toLowerCase()}</button></span>
      {views.map((v) => (
        <ViewTab
          key={v.id} view={v} active={v.id === active} changed={changed} onPick={() => onPick(v)}
          onRename={(name) => onChange(views.map((x) => (x.id === v.id ? { ...x, name } : x)))}
          onUpdate={() => onChange(views.map((x) => (x.id === v.id ? { ...x, state: current } : x)))}
          onRemove={() => { onPick(null); onChange(views.filter((x) => x.id !== v.id)); }}
        />
      ))}
    </div>
  );
}

// ───────────────────────── actions on a selection ─────────────────────────

/** Runs a write per entry, a few at a time so the page keeps up. Failures are reported by the store. */
async function each(list: Entity[], job: (e: Entity) => Promise<unknown> | undefined): Promise<void> {
  for (let i = 0; i < list.length; i += 6) await Promise.allSettled(list.slice(i, i + 6).map((e) => job(e)));
}

export function BulkBar({ def, picked, total, onAll, onClear }: { def: CollectionDef; picked: Entity[]; total: number; onAll: () => void; onClear: () => void }) {
  const index = useIndex();
  const tagPop = usePopover();
  const [tag, setTag] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (job: (e: Entity) => Promise<unknown> | undefined) => { setBusy(true); await each(picked, job); setBusy(false); };
  const listOf = (e: Entity, key: 'tags' | 'branches') => asStrings(e[key]);
  const add = (key: 'tags' | 'branches', v: string) => run((e) => (listOf(e, key).includes(v) ? undefined : patchEntity(e.id, { [key]: [...listOf(e, key), v] })));
  const drop = (key: 'tags' | 'branches', v: string) => run((e) => {
    const rest = listOf(e, key).filter((x) => x !== v);
    return rest.length === listOf(e, key).length ? undefined : patchEntity(e.id, { [key]: rest.length ? rest : null });
  });
  const used = [...new Set(picked.flatMap((e) => listOf(e, 'tags')))].sort((a, b) => a.localeCompare(b));
  const known = [...new Set([...index.byId.values()].flatMap((e) => asStrings(e.tags)))].filter((t) => !picked.every((e) => listOf(e, 'tags').includes(t))).sort((a, b) => a.localeCompare(b));
  const inBranches = new Set(picked.flatMap((e) => listOf(e, 'branches')));
  const branchItem = (id: string, onSelect: () => void): MenuItem => {
    const b = index.byId.get(id);
    return { label: <Chip hue={(asString(b?.color) || 'coral') as Hue} icon="GitBranch">{asString(b?.name) || id}</Chip>, onSelect };
  };
  const addTag = (t: string) => { if (!t.trim()) return; tagPop.close(); setTag(''); void add('tags', t.trim()); };
  const remove = async () => {
    const what = countOf(def, picked.length);
    const yes = await confirm({ title: `Delete ${what}?`, message: 'The files are moved to the project\'s trash folder. Links to them from other entries will point at nothing.', confirmLabel: `Delete ${picked.length}`, danger: true });
    if (!yes) return;
    const before = new Set(useToasts.getState().items.map((t) => t.id));
    const gone: Entity[] = [];
    await run((e) => deleteEntity(e.id).then(() => { gone.push(e); }));
    onClear();
    if (gone.length < 2) return;
    // One message with one Undo instead of one per entry.
    for (const t of useToasts.getState().items) if (!before.has(t.id) && t.message.startsWith('Deleted "')) dismissToast(t.id);
    toast(`Deleted ${gone.length} entries`, { icon: 'Trash2', duration: 12_000, action: { label: 'Undo', run: () => { void each(gone, (e) => createEntity(e.type, e)); } } });
  };
  return (
    <div className="lst-bulk" role="toolbar" aria-label="Actions for the selected entries">
      <span className="strong">{picked.length} selected</span>
      {picked.length < total && <Button size="sm" variant="ghost" onClick={onAll}>Select all {total}</Button>}
      <Menu label="Status" placement="top-start" trigger={(p) => <Button size="sm" busy={busy} iconEnd="ChevronDown" {...p}>Status</Button>}
        items={MATURITY.map((m) => ({ label: <Chip hue={m.hue}>{m.label}</Chip>, onSelect: () => { void run((e) => (e.status === m.value ? undefined : patchEntity(e.id, { status: m.value }))); } }))} />
      <Button size="sm" disabled={busy} iconEnd="ChevronDown" {...tagPop.trigger}>Tags</Button>
      <Popover open={tagPop.open} onClose={tagPop.close} anchor={tagPop.anchor} placement="top-start" width="19rem" label="Tags">
        <div className="lst-tagpanel">
          <div className="row"><TextInput autoFocus value={tag} onChange={setTag} onEnter={() => addTag(tag)} aria-label="Tag to add" placeholder="Add a tag" /><Button variant="primary" disabled={!tag.trim()} onClick={() => addTag(tag)}>Add</Button></div>
          {known.length > 0 && <div className="row wrap gap-1">{known.filter((t) => t.toLowerCase().includes(tag.trim().toLowerCase())).slice(0, 16).map((t) => <Chip key={t} outline icon="Plus" onClick={() => addTag(t)}>{t}</Chip>)}</div>}
          {used.length > 0 && <><span className="label">Remove</span><div className="row wrap gap-1">{used.map((t) => <Chip key={t} icon="X" onClick={() => { tagPop.close(); void drop('tags', t); }}>{t}</Chip>)}</div></>}
        </div>
      </Popover>
      {def.key !== 'branches' && index.byType.branches.length > 0 && (
        <Menu label="Branches" placement="top-start" trigger={(p) => <Button size="sm" disabled={busy} iconEnd="ChevronDown" {...p}>Branch</Button>}
          items={[
            { heading: 'Add to' },
            ...index.byType.branches.map((b) => branchItem(b.id, () => { void add('branches', b.id); })),
            ...(inBranches.size ? [{ heading: 'Remove from' }, ...[...inBranches].map((id) => branchItem(id, () => { void drop('branches', id); }))] : []),
          ]} />
      )}
      {picked.length > 1 && <Button size="sm" disabled={busy} onClick={() => { void mergeDialog(picked.map((e) => e.id)).then((merged) => { if (merged) onClear(); }); }}>Merge…</Button>}
      <Button size="sm" variant="danger" icon="Trash2" disabled={busy} onClick={() => { void remove(); }}>Delete</Button>
      <button type="button" className="ui-iconbtn is-ghost is-sm" aria-label="Clear the selection" onClick={onClear}><Icon name="X" size="sm" /></button>
    </div>
  );
}
