// Reference works, one row each. A row opens downwards into the whole entry.

import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { matchOption, optionLabel } from '../../../shared/options.ts';
import { EntityActions, EntityChip, EntitySheet, FieldSelect, imageFiles, ListEditor, newOptionLabel, RefsField, ReviewDot, Slide, uploadImages, useFieldOptions, useFlash, usePlainText } from '../../entity/index.ts';
import { useChangeFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity, useIsSelected } from '../../lib/router.ts';
import { byName, createEntity, mediaUrl, patchEntity, useBadger } from '../../lib/store.ts';
import { asNumber, asRows, asString, asStrings, cx, isEmpty, plural } from '../../lib/util.ts';
import { Button, Chip, EmptyState, Field, Icon, IconButton, Modal, openLightbox, SearchInput, Select, TextInput, Toggle } from '../../ui/index.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { EntityFilter, FilterMenu } from '../timeline/filters.tsx';
import { chooseImages, imagesOf, KIND, kindIcon, kindOption, useWorkKinds } from './parts.ts';

interface State { kinds: string[]; tags: string[]; applies: string[]; cut: boolean; sort: 'name' | 'year' | 'changed'; desc: boolean; group: 'kind' | '' }
const TYPES: CollectionKey[] = ['inspirations'];
const SORTS = [{ value: 'name', label: 'Name' }, { value: 'year', label: 'Year' }, { value: 'changed', label: 'Recently changed' }];

function revive(saved: Partial<State> | null): State {
  return {
    kinds: asStrings(saved?.kinds), tags: asStrings(saved?.tags), applies: asStrings(saved?.applies), cut: saved?.cut === true, desc: saved?.desc === true,
    sort: saved?.sort === 'year' || saved?.sort === 'changed' ? saved.sort : 'name', group: saved?.group === '' ? '' : 'kind',
  };
}

export const save = (id: string, key: string) => (value: unknown): Promise<unknown> =>
  patchEntity(id, { [key]: value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? null : value });

export const tagsOf = (entries: Entity[]): string[] => [...new Set(entries.flatMap((e) => asStrings(e.tags)))].sort((a, b) => a.localeCompare(b));

/** Every word has to occur somewhere in the entry. */
export function matches(e: Entity, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = JSON.stringify([e.name, e.creator, e.year, e.summary, e.body, e.take, e.avoid, e.tags, e.urls, e.images]).toLowerCase();
  return words.every((w) => text.includes(w));
}

async function addPictures(id: string, files: File[]): Promise<void> {
  const added = await uploadImages(files.filter((f) => f.type.startsWith('image/')));
  const e = useBadger.getState().entities[id];
  if (added.length && e) await patchEntity(id, { images: [...asRows(e.images), ...added] }).catch(() => undefined);
}

const SHOWN = 3;
function ShortItem({ text }: { text: string }) {
  return <li className="clamp-2">{usePlainText(text)}</li>;
}
function ShortList({ items }: { items: string[] }) {
  return (
    <ul className="insp-short">
      {items.slice(0, SHOWN).map((t, i) => <ShortItem key={i} text={t} />)}
      {items.length > SHOWN && <li className="meta is-more">{items.length - SHOWN} more</li>}
    </ul>
  );
}

const OMIT = ['name', 'take', 'avoid', 'appliesTo', 'kind'];

const WorkRow = memo(function WorkRow({ entity: e, faded, open, onToggle }: { entity: Entity; faded: boolean; open: boolean; onToggle: (id: string) => void }) {
  const flash = useFlash(e.id);
  const selected = useIsSelected(e.id);
  const summary = usePlainText(asString(e.summary) || e.body);
  const [over, setOver] = useState(false);
  const kind = asString(e.kind);
  const images = imagesOf(e);
  const name = asString(e.name) || e.id;
  const by = [asString(e.creator), asString(e.year)].filter(Boolean).join(' · ');
  const drag = {
    // The opened entry below takes pictures by itself.
    onDragOver: (ev: DragEvent) => { if (ev.dataTransfer.types.includes('Files') && !(ev.target instanceof Element && ev.target.closest('.sheet'))) { ev.preventDefault(); ev.stopPropagation(); setOver(true); } },
    onDragLeave: (ev: DragEvent) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver(false); },
    onDrop: (ev: DragEvent) => {
      setOver(false);
      const files = imageFiles(ev.dataTransfer);
      if (!files.length || ev.defaultPrevented) return;
      ev.preventDefault();
      void addPictures(e.id, files);
    },
  };
  const cell = (label: string, content: ReactNode, className?: string) => <div className={cx('insp-cell', className)}><span className="label insp-cell-label">{label}</span>{content}</div>;
  return (
    <article className={cx('insp-work', faded && 'is-unfocused', open && 'is-open', selected && 'is-selected', over && 'is-over', e.status === 'cut' && 'is-cut', flash && 'flash')} data-insp={e.id} {...drag}>
      <div className="insp-work-row" onClick={(ev) => {
        if (open || (ev.target instanceof Element && ev.target.closest('button, a, input'))) return;
        if (window.getSelection()?.isCollapsed === false) return; // selecting text to copy
        onToggle(e.id);
      }}>
        <IconButton icon="ChevronRight" size="sm" label={open ? 'Collapse' : 'Expand'} aria-expanded={open} className="insp-twist" onClick={() => onToggle(e.id)} />
        {images.length > 0
          ? <button type="button" className="insp-cover" aria-label={`View images of ${name}`} onClick={() => openLightbox(images)}><img src={mediaUrl(images[0].src)} alt="" loading="lazy" draggable={false} /></button>
          : <button type="button" className="insp-cover is-empty" data-hue={kindOption(kind)?.hue ?? 'slate'} aria-label={`Add an image to ${name}`} title="Add image" onClick={() => chooseImages((files) => { void addPictures(e.id, files); })}><Icon name={kindIcon(kind)} size="lg" /></button>}
        <div className="insp-who">
          <span className="row gap-1"><button type="button" className="ent-name strong insp-name" aria-expanded={open} onClick={() => onToggle(e.id)}>{name}</button><ReviewDot id={e.id} /></span>
          {by && <span className="meta">{by}</span>}
          <span><FieldSelect def={KIND} value={kind} placeholder="Kind" clearable={false} onChange={(v) => { void save(e.id, 'kind')(v).catch(() => undefined); }} /></span>
          {!open && summary && <span className="meta clamp-3">{summary}</span>}
        </div>
        {cell('What we take', open
          ? <ListEditor value={e.take} onChange={save(e.id, 'take')} label="What we take" placeholder="Add what we take" />
          : <ShortList items={asStrings(e.take)} />)}
        {cell('Keep distinct', open
          ? <ListEditor value={e.avoid} onChange={save(e.id, 'avoid')} label="Keep distinct" placeholder="Add what to keep distinct" />
          : <ShortList items={asStrings(e.avoid)} />)}
        {cell('Applies to', open
          ? <RefsField to="any" value={e.appliesTo} exclude={[e.id]} onChange={(ids) => { void save(e.id, 'appliesTo')(ids).catch(() => undefined); }} />
          : <div className="row wrap gap-1">{asStrings(e.appliesTo).map((id) => <EntityChip key={id} id={id} />)}</div>, !open && isEmpty(e.appliesTo) ? 'is-blank' : undefined)}
        <span className="insp-panel">
          <IconButton icon="PanelRight" size="sm" label="Open in panel" onClick={() => openEntity(e.id)} />
          <EntityActions id={e.id} />
        </span>
      </div>
      <Slide open={open}><div className="insp-sheet"><EntitySheet id={e.id} omit={OMIT} dense /></div></Slide>
    </article>
  );
});

/** Name and kind for a new work; everything else is filled in on its row. */
export function AddWork({ kind: preset, onDone }: { kind: string; onDone: (e: Entity | null) => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState(preset);
  const [newKind, setNewKind] = useState('');
  const [creator, setCreator] = useState('');
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const all = useFieldOptions(KIND);
  const workKinds = useWorkKinds();
  // A kind that was just typed is not in use yet, so it is not among the choices by itself.
  const kinds = workKinds.some((k) => k.value === kind) ? workKinds : [...workKinds, { value: kind, label: optionLabel(KIND, kind), hue: kindOption(kind)?.hue ?? 'slate' as const }];
  const takeKind = () => { if (newKind.trim()) setKind(matchOption(all, newKind)); setNewKind(''); };
  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const y = asNumber(year);
    const made = await createEntity('inspirations', {
      name: name.trim(), kind, ...(creator.trim() ? { creator: creator.trim() } : {}), ...(y === undefined ? {} : { year: y }),
    }).catch(() => null);
    setBusy(false);
    if (made) onDone(made);
  };
  const enter = () => { void submit(); };
  return (
    <Modal open size="sm" title="Add work" icon="Lightbulb" hue="butter" onClose={() => onDone(null)} footer={(
      <>
        <Button variant="ghost" onClick={() => onDone(null)}>Cancel</Button>
        <Button variant="primary" busy={busy} disabled={!name.trim()} onClick={enter}>Add</Button>
      </>
    )}>
      <div className="stack">
        <Field label="Name"><TextInput autoFocus value={name} onChange={setName} onEnter={enter} /></Field>
        <div className="row wrap gap-1" role="radiogroup" aria-label="Kind">
          {kinds.map((k) => (
            <button key={k.value} type="button" role="radio" aria-checked={k.value === kind} className={cx('insp-kind', k.value === kind && 'is-on')} data-hue={k.hue} onClick={() => setKind(k.value)}>
              <Icon name={kindIcon(k.value)} size="sm" />{k.label}
            </button>
          ))}
        </div>
        {/* Taken on leaving the box too, so that "Add" right after typing includes it. */}
        <TextInput value={newKind} onChange={setNewKind} onEnter={takeKind} onBlur={takeKind} aria-label={newOptionLabel(KIND).replace(/…$/, '')} placeholder={newOptionLabel(KIND)} />
        <div className="insp-pair">
          <Field label="Creator"><TextInput value={creator} onChange={setCreator} onEnter={enter} /></Field>
          <Field label="Year"><TextInput inputMode="numeric" value={year} onChange={setYear} onEnter={enter} /></Field>
        </div>
      </div>
    </Modal>
  );
}

const COMPARE: Record<State['sort'], (a: Entity, b: Entity) => number> = {
  name: byName,
  year: (a, b) => (asNumber(a.year) ?? 1e9) - (asNumber(b.year) ?? 1e9) || byName(a, b),
  changed: (a, b) => asString(b.updatedAt).localeCompare(asString(a.updatedAt)) || byName(a, b),
};

export function WorksTab({ works, onAdd, opened, onOpened, bar }: {
  works: Entity[]; onAdd: (kind?: string) => void; opened: string[]; onOpened: (ids: string[] | ((ids: string[]) => string[])) => void;
  /** The place in the page's toolbar where the search and filters go. */
  bar: HTMLElement | null;
}) {
  const [saved, setSaved] = usePref<Partial<State> | null>('insp.works', null);
  const state = useMemo(() => revive(saved), [saved]);
  const set = (patch: Partial<State>) => setSaved({ ...state, ...patch });
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const workKinds = useWorkKinds();
  const pool = useMemo(() => works.filter((e) => state.cut || e.status !== 'cut'), [works, state.cut]);
  const shown = useMemo(() => {
    const list = pool.filter((e) => (!state.kinds.length || state.kinds.includes(asString(e.kind)))
      && (!state.tags.length || state.tags.some((t) => asStrings(e.tags).includes(t)))
      && (!state.applies.length || state.applies.some((id) => asStrings(e.appliesTo).includes(id)))
      && matches(e, query)).sort(COMPARE[state.sort]);
    return state.desc ? list.reverse() : list;
  }, [pool, state, query]);
  const groups = useMemo(() => {
    if (!state.group) return [{ kind: '', items: shown }];
    const order = [...workKinds.map((k) => k.value), ...new Set(shown.map((e) => asString(e.kind)).filter((k) => !workKinds.some((x) => x.value === k)))];
    return order.map((kind) => ({ kind, items: shown.filter((e) => asString(e.kind) === kind) })).filter((g) => g.items.length);
  }, [shown, state.group, workKinds]);
  const toggle = useCallback((id: string) => onOpened((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])), [onOpened]);
  const focus = useChangeFocus();
  const filtering = !!search || state.kinds.length + state.tags.length + state.applies.length > 0;
  const clear = () => { setSearch(''); set({ kinds: [], tags: [], applies: [] }); };
  const anyOpen = shown.some((e) => opened.includes(e.id));

  if (!works.length) return <EmptyState icon="Clapperboard" hue="butter" title="No works yet" actions={<Button variant="primary" icon="Plus" onClick={() => onAdd()}>Add a work</Button>} />;
  return (
    <>
      {bar && createPortal(<>
        <SearchInput value={search} onChange={setSearch} placeholder="Search works" />
        <FilterMenu label="Kind" options={workKinds} value={state.kinds} onChange={(kinds) => set({ kinds })} />
        <FilterMenu label="Tags" options={tagsOf(works).map((t) => ({ value: t, label: t }))} value={state.tags} onChange={(tags) => set({ tags })} />
        <EntityFilter label="Applies to" to="any" value={state.applies} onChange={(applies) => set({ applies })} />
        {works.some((e) => e.status === 'cut') && <Toggle checked={state.cut} onChange={(cut) => set({ cut })} label="Show cut" />}
        {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
        <span className="spacer" />
        <span className="meta">{shown.length === works.length ? plural(works.length, 'work') : `${shown.length} of ${works.length}`}</span>
        <Button variant="ghost" size="sm" onClick={() => onOpened(anyOpen ? [] : shown.map((e) => e.id))}>{anyOpen ? 'Collapse all' : 'Expand all'}</Button>
        <Select size="sm" label="Group by" value={state.group} placeholder="No grouping" options={[{ value: 'kind', label: 'By kind' }]} onChange={(g) => set({ group: g === 'kind' ? 'kind' : '' })} />
        <span className="row gap-1">
          <Select size="sm" label="Sort by" value={state.sort} options={SORTS} onChange={(sort) => set({ sort: sort as State['sort'] })} />
          <IconButton size="sm" icon={state.desc ? 'ArrowUp' : 'ArrowDown'} label={state.desc ? 'Reversed order' : 'Normal order'} onClick={() => set({ desc: !state.desc })} />
        </span>
      </>, bar)}
      {shown.length === 0 ? <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} /> : (
        <div className="insp-works">
          <div className="insp-work-head label" aria-hidden><span /><span /><span>Work</span><span>What we take</span><span>Keep distinct</span><span>Applies to</span><span /></div>
          {groups.map((g) => (
            <section key={g.kind || 'none'} className="insp-group">
              {state.group && (
                <header className="row insp-group-head">
                  <Chip hue={kindOption(g.kind)?.hue} icon={kindIcon(g.kind)}>{kindOption(g.kind)?.label ?? (g.kind || 'No kind')}</Chip>
                  <span className="meta">{g.items.length}</span>
                  <IconButton icon="Plus" size="sm" label="Add work here" onClick={() => onAdd(g.kind)} />
                </header>
              )}
              <div className="insp-rows">{focus.sort(g.items).map((e) => <WorkRow key={e.id} entity={e} faded={focus.level(e.id) === 'out'} open={opened.includes(e.id)} onToggle={toggle} />)}</div>
            </section>
          ))}
          <DeletedLine types={TYPES} />
        </div>
      )}
    </>
  );
}
