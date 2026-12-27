// Saved web pages and loose notes, stacked, with one box at the top that takes either.

import { memo, useDeferredValue, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CollectionKey, Entity, WebRef } from '../../../shared/types.ts';
import { EntityActions, EntitySheet, MarkdownEditor, RefsField, ReviewDot, Slide, useFlash } from '../../entity/index.ts';
import { useChangeFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { useIsSelected } from '../../lib/router.ts';
import { byName, createEntity } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx } from '../../lib/util.ts';
import { Button, EmptyState, Icon, IconButton, IconTile, SearchInput, SegmentedControl, Select, TextArea, Toggle } from '../../ui/index.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { EntityFilter, FilterMenu } from '../timeline/filters.tsx';
import { hostOf, isUrl, kindIcon, kindOption, nameFromUrl, safeHref } from './parts.ts';
import { matches, save, tagsOf } from './WorksTab.tsx';

interface State { kind: 'all' | 'link' | 'note'; tags: string[]; applies: string[]; sort: 'new' | 'name'; cut: boolean }
const NAME_LENGTH = 70;
const TYPES: CollectionKey[] = ['inspirations'];

function revive(saved: Partial<State> | null): State {
  return { kind: saved?.kind === 'link' || saved?.kind === 'note' ? saved.kind : 'all', tags: asStrings(saved?.tags), applies: asStrings(saved?.applies), sort: saved?.sort === 'name' ? 'name' : 'new', cut: saved?.cut === true };
}

/** What a line typed into the box becomes: a link when it starts with an address, otherwise a note. */
function entryFrom(text: string): Partial<Entity> {
  const [first, ...rest] = text.split(/\s+/);
  if (isUrl(first)) {
    const about = rest.join(' ');
    return { kind: 'link', name: about && about.length <= NAME_LENGTH ? about : nameFromUrl(first), urls: [{ url: first }], ...(about.length > NAME_LENGTH ? { body: about } : {}) };
  }
  const line = text.split('\n')[0].trim();
  if (line === text && line.length <= NAME_LENGTH) return { kind: 'note', name: line };
  const cut = line.length <= NAME_LENGTH ? line : `${line.slice(0, NAME_LENGTH).replace(/\s+\S*$/, '')}…`;
  return { kind: 'note', name: cut, body: text };
}

function QuickAdd() {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    const made = await createEntity('inspirations', entryFrom(value)).catch(() => null);
    setBusy(false);
    // Keep anything typed while it was being saved.
    if (made) setText((now) => (now.trim() === value ? '' : now));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void add();
  };
  return (
    <div className="insp-quick">
      <TextArea rows={1} value={text} onChange={setText} onKeyDown={onKeyDown} placeholder="Paste a link or type a note" aria-label="Paste a link or type a note" />
      <Button variant="primary" icon="Plus" busy={busy} disabled={!text.trim()} onClick={() => { void add(); }}>Add</Button>
    </div>
  );
}

const OMIT = ['name', 'body', 'appliesTo'];

const LinkRow = memo(function LinkRow({ entity: e, faded }: { entity: Entity; faded: boolean }) {
  const flash = useFlash(e.id);
  const selected = useIsSelected(e.id);
  const [open, setOpen] = useState(false);
  const kind = asString(e.kind);
  const urls = asRows<WebRef>(e.urls).filter((u) => asString(u.url));
  return (
    <article className={cx('insp-link', faded && 'is-unfocused', selected && 'is-selected', e.status === 'cut' && 'is-cut', flash && 'flash')}>
      <IconTile icon={kindIcon(kind)} hue={kindOption(kind)?.hue} />
      <div className="grow stack gap-1">
        <div className="row gap-2">
          <div className="grow"><MarkdownEditor singleLine value={e.name} className="strong" label="Title" placeholder="Title" onChange={(name) => (name.trim() ? save(e.id, 'name')(name.trim()) : undefined)} /></div>
          <ReviewDot id={e.id} />
          <IconButton icon="ChevronRight" size="sm" label={open ? 'Collapse' : 'Expand'} aria-expanded={open} className="insp-twist" onClick={() => setOpen(!open)} />
          <EntityActions id={e.id} />
        </div>
        {urls.length > 0 && (
          <div className="insp-urls">
            {urls.map((u, i) => {
              const url = asString(u.url);
              const href = safeHref(url);
              const label = <><Icon name="ExternalLink" size="sm" /><span className="truncate">{asString(u.title) || url.replace(/^https?:\/\/(www\.)?/i, '')}</span></>;
              return href ? <a key={i} href={href} target="_blank" rel="noreferrer" title={url}>{label}</a> : <span key={i} className="muted" title={hostOf(url)}>{label}</span>;
            })}
          </div>
        )}
        <MarkdownEditor value={e.body} label="Note" placeholder="Add a note" onChange={save(e.id, 'body')} />
        <RefsField to="any" value={e.appliesTo} exclude={[e.id]} placeholder="Applies to" onChange={(ids) => { void save(e.id, 'appliesTo')(ids).catch(() => undefined); }} />
        <Slide open={open}><div className="insp-sheet"><EntitySheet id={e.id} omit={OMIT} dense /></div></Slide>
      </div>
    </article>
  );
});

export function LinksTab({ entries, bar }: { entries: Entity[]; /** The place in the page's toolbar where the search and filters go. */ bar: HTMLElement | null }) {
  const [saved, setSaved] = usePref<Partial<State> | null>('insp.links', null);
  const state = useMemo(() => revive(saved), [saved]);
  const set = (patch: Partial<State>) => setSaved({ ...state, ...patch });
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const shown = useMemo(() => entries.filter((e) => (state.cut || e.status !== 'cut') && (state.kind === 'all' || e.kind === state.kind)
    && (!state.tags.length || state.tags.some((t) => asStrings(e.tags).includes(t)))
    && (!state.applies.length || state.applies.some((id) => asStrings(e.appliesTo).includes(id)))
    && matches(e, query)).sort(state.sort === 'name' ? byName : (a, b) => asString(b.createdAt).localeCompare(asString(a.createdAt))), [entries, state, query]);
  const focus = useChangeFocus();
  const filtering = !!search || state.kind !== 'all' || state.tags.length + state.applies.length > 0;
  const clear = () => { setSearch(''); set({ kind: 'all', tags: [], applies: [] }); };
  return (
    <div className="insp-links">
      <QuickAdd />
      {entries.length > 0 && bar && createPortal(<>
          <SearchInput value={search} onChange={setSearch} placeholder="Search links and notes" />
          <SegmentedControl label="Show" value={state.kind} onChange={(kind) => set({ kind })} options={[{ value: 'all', label: 'All' }, { value: 'link', label: 'Links' }, { value: 'note', label: 'Notes' }]} />
          <FilterMenu label="Tags" options={tagsOf(entries).map((t) => ({ value: t, label: t }))} value={state.tags} onChange={(tags) => set({ tags })} />
          <EntityFilter label="Applies to" to="any" value={state.applies} onChange={(applies) => set({ applies })} />
          {entries.some((e) => e.status === 'cut') && <Toggle checked={state.cut} onChange={(cut) => set({ cut })} label="Show cut" />}
          {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
          <span className="spacer" />
          <Select size="sm" label="Sort by" value={state.sort} options={[{ value: 'new', label: 'Newest first' }, { value: 'name', label: 'Name' }]} onChange={(v) => set({ sort: v === 'name' ? 'name' : 'new' })} />
      </>, bar)}
      {entries.length > 0 && shown.length === 0 && <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />}
      <div className="insp-rows">{focus.sort(shown).map((e) => <LinkRow key={e.id} entity={e} faded={focus.level(e.id) === 'out'} />)}</div>
      <DeletedLine types={TYPES} />
    </div>
  );
}
