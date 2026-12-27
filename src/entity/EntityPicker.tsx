// Choosing entities: the searchable picker and the ref / refs field controls built on it.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTIONS } from '../../shared/schema.ts';
import { byName, createEntity, isVisible, useIndex } from '../lib/store.ts';
import { asString, asStrings, cx, matchScore } from '../lib/util.ts';
import { IconButton } from '../ui/Button.tsx';
import { IconTile } from '../ui/Chip.tsx';
import { EntityTile } from './Silhouette.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SearchInput } from '../ui/Inputs.tsx';
import { Popover, usePopover } from '../ui/Popover.tsx';
import type { PopoverProps, TriggerProps } from '../ui/Popover.tsx';
import { EntityChip } from './EntityChip.tsx';

export type Allowed = CollectionKey[] | 'any' | undefined;

const allowedKeys = (to: Allowed): CollectionKey[] => (Array.isArray(to) && to.length ? to : COLLECTIONS.map((c) => c.key));

/** Entities of the allowed collections matching a query, best first. */
export function searchEntities(query: string, to: Allowed, byType: Record<CollectionKey, Entity[]>, limit = 50): Entity[] {
  const q = query.trim();
  const found: { e: Entity; score: number }[] = [];
  for (const key of allowedKeys(to)) {
    for (const e of byType[key] ?? []) {
      let score = matchScore(q, asString(e.name));
      if (!score && q) score = Math.max(matchScore(q, e.id) * 0.6, e.summary && asString(e.summary).toLowerCase().includes(q.toLowerCase()) ? 8 : 0);
      if (!score) continue;
      if (!isVisible(e)) score *= 0.7;
      if (e.status === 'cut') score *= 0.4;
      found.push({ e, score });
    }
  }
  return found.sort((a, b) => b.score - a.score || byName(a.e, b.e)).slice(0, limit).map((x) => x.e);
}

export interface EntityPickerPanelProps {
  to?: CollectionKey[] | 'any';
  value: string[];
  onChange: (ids: string[]) => void;
  multi?: boolean;
  /** Ids that must not be offered (usually the entity being edited). */
  exclude?: string[];
  /** Offer "Create … as new" (default true). */
  allowCreate?: boolean;
  /** Extra fields for entities created from here. */
  createPreset?: Partial<Entity>;
  onClose?: () => void;
  placeholder?: string;
}

/** The search list itself, for embedding in your own popover or panel. */
export function EntityPickerPanel({ to, value, onChange, multi, exclude, allowCreate = true, createPreset, onClose, placeholder }: EntityPickerPanelProps) {
  const index = useIndex();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const keys = allowedKeys(to);
  const results = useMemo(
    () => searchEntities(query, to, index.byType, 80).filter((e) => !exclude?.includes(e.id)),
    [query, to, index, exclude],
  );
  const text = query.trim();
  const exact = results.some((e) => asString(e.name).toLowerCase() === text.toLowerCase());
  const creatable = allowCreate && text && !(exact && keys.length === 1) ? keys : [];
  const total = results.length + creatable.length;
  const at = Math.min(active, Math.max(0, total - 1));

  useEffect(() => {
    list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const pick = (id: string) => {
    if (!multi) { onChange([id]); onClose?.(); return; }
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  };
  const make = async (type: CollectionKey) => {
    if (busy) return;
    setBusy(true);
    try {
      const e = await createEntity(type, { ...createPreset, name: text });
      setQuery('');
      onChange(multi ? [...value, e.id] : [e.id]);
      if (!multi) onClose?.();
    } catch { /* the store has shown the error */ } finally { setBusy(false); }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive(Math.min(at + 1, total - 1));
    else if (e.key === 'ArrowUp') setActive(Math.max(at - 1, 0));
    else if (e.key === 'Enter') {
      if (at < results.length) { if (results[at]) pick(results[at].id); } else void make(creatable[at - results.length]);
    } else return;
    e.preventDefault();
  };

  const many = keys.length > 1;
  return (
    <div className="ent-picker">
      <SearchInput
        autoFocus value={query} onKeyDown={onKeyDown}
        onChange={(q) => { setQuery(q); setActive(0); }}
        placeholder={placeholder ?? (many ? 'Search or type a new name…' : `Search ${COLLECTION_BY_KEY[keys[0]].plural.toLowerCase()} or type a new name…`)}
      />
      <div className="ent-picker-list" role="listbox" aria-multiselectable={multi} ref={list}>
        {results.map((e, i) => {
          const def = COLLECTION_BY_KEY[e.type];
          const on = value.includes(e.id);
          return (
            <button key={e.id} type="button" role="option" aria-selected={on} tabIndex={-1} data-active={i === at} className={cx('ent-option', e.status === 'cut' && 'is-cut')}
              onPointerMove={() => { if (i !== at) setActive(i); }} onClick={() => pick(e.id)}>
              <EntityTile entity={e} />
              <span className="ent-name truncate grow">{asString(e.name) || e.id}</span>
              {many && <span className="meta">{def?.singular}</span>}
              {on && <Icon name="Check" size="sm" />}
            </button>
          );
        })}
        {creatable.map((key, n) => {
          const def = COLLECTION_BY_KEY[key];
          const i = results.length + n;
          return (
            <button key={`new-${key}`} type="button" role="option" aria-selected={false} tabIndex={-1} data-active={i === at} className={cx('ent-option is-create', n === 0 && results.length > 0 && 'is-first')}
              disabled={busy} onPointerMove={() => { if (i !== at) setActive(i); }} onClick={() => { void make(key); }}>
              <IconTile icon="Plus" hue={def.hue} size="sm" />
              <span className="truncate grow">Create <span className="strong">{text}</span> as new {def.singular.toLowerCase()}</span>
            </button>
          );
        })}
        {total === 0 && <p className="meta ent-picker-none">{text ? 'Nothing matches.' : 'Nothing here yet. Type a name to create the first one.'}</p>}
      </div>
    </div>
  );
}

export interface EntityPickerProps extends Omit<EntityPickerPanelProps, 'onClose'> {
  /** Render the button that opens the picker: (props) => <Button {...props}>Add</Button> */
  trigger: (props: TriggerProps) => ReactNode;
  placement?: PopoverProps['placement'];
}

/** Popover search across allowed collections. Single: picks and closes. multi: toggles and stays open. */
export function EntityPicker({ trigger, placement, ...panel }: EntityPickerProps) {
  const pop = usePopover();
  return (
    <>
      {trigger(pop.trigger)}
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} placement={placement} width="22rem" label="Choose an entry">
        <EntityPickerPanel {...panel} onClose={() => { pop.close(); pop.anchor?.focus(); }} />
      </Popover>
    </>
  );
}

const nounFor = (to: Allowed): string => (Array.isArray(to) && to.length === 1 ? COLLECTION_BY_KEY[to[0]].singular.toLowerCase() : 'entry');

/** One entity reference: chip with change and clear, or a quiet "choose" pill. undefined = cleared. */
export function RefField({ to, value, onChange, exclude, placeholder, createPreset }: {
  to?: CollectionKey[] | 'any'; value: unknown; onChange: (id: string | undefined) => void; exclude?: string[]; placeholder?: string; createPreset?: Partial<Entity>;
}) {
  const id = asString(value);
  const picker = (trigger: EntityPickerProps['trigger']) => (
    <EntityPicker to={to} value={id ? [id] : []} exclude={exclude} createPreset={createPreset} onChange={(ids) => onChange(ids[0])} trigger={trigger} />
  );
  if (!id) {
    return picker((p) => (
      <button type="button" className="ui-optsel is-empty" {...p}>
        <span className="truncate">{placeholder ?? `Choose ${nounFor(to)}…`}</span><Icon name="ChevronDown" size="sm" />
      </button>
    ));
  }
  return (
    <span className="row gap-1 ent-ref">
      <EntityChip id={id} onRemove={() => onChange(undefined)} />
      {picker((p) => <IconButton icon="Pencil" size="sm" label="Change" className="ent-quiet" {...p} />)}
    </span>
  );
}

/** Several entity references as chips plus an add button. */
export function RefsField({ to, value, onChange, exclude, placeholder, createPreset }: {
  to?: CollectionKey[] | 'any'; value: unknown; onChange: (ids: string[]) => void; exclude?: string[]; placeholder?: string; createPreset?: Partial<Entity>;
}) {
  const ids = asStrings(value);
  return (
    <div className="row wrap gap-1">
      {ids.map((id) => <EntityChip key={id} id={id} onRemove={() => onChange(ids.filter((x) => x !== id))} />)}
      <EntityPicker
        multi to={to} value={ids} exclude={exclude} createPreset={createPreset} onChange={onChange}
        trigger={(p) => (ids.length
          ? <IconButton icon="Plus" size="sm" label={`Add ${nounFor(to)}`} {...p} />
          : <button type="button" className="ui-optsel is-empty" {...p}><Icon name="Plus" size="sm" /><span className="truncate">{placeholder ?? `Add ${nounFor(to)}`}</span></button>)}
      />
    </div>
  );
}
