// The mood board: every picture in the project, filterable. Drop or paste anywhere to add more.

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CollectionKey, Entity, ImageRef } from '../../../shared/types.ts';
import { COLLECTIONS } from '../../../shared/schema.ts';
import { EntityActions, EntityChip, EntityPicker, EntityPickerPanel } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { isVisible, mediaUrl, useIndex, useBadger } from '../../lib/store.ts';
import { asNumber, asString, asStrings, clamp, cx, plural } from '../../lib/util.ts';
import { Button, EmptyState, Icon, IconButton, openLightbox, Popover, SearchInput, SegmentedControl, Select, Spinner, toast } from '../../ui/index.ts';
import { EntityFilter, FilterMenu } from '../timeline/filters.tsx';
import { addUrl, attachImage, chooseImages, imagesOf, urlFromDrop, urlsIn } from './parts.ts';
import type { Imports, Job } from './parts.ts';
import { matches, tagsOf } from './WorksTab.tsx';

interface State { source: 'inspirations' | 'all'; types: string[]; tags: string[]; entries: string[]; sort: 'new' | 'name' }
interface Tile { src: string; caption: string; owners: Entity[] }

const SIZE = { min: 8, max: 30, start: 15 };
const DRAG_TYPE = 'application/x-badger-image';
const RECENT = 6;

function revive(saved: Partial<State> | null): State {
  return { source: saved?.source === 'all' ? 'all' : 'inspirations', types: asStrings(saved?.types), tags: asStrings(saved?.tags), entries: asStrings(saved?.entries), sort: saved?.sort === 'name' ? 'name' : 'new' };
}

/** The same picture on several entries is one tile that names them all. */
function tilesOf(entries: Entity[]): Tile[] {
  const bySrc = new Map<string, Tile>();
  for (const e of entries) {
    for (const img of imagesOf(e)) {
      const known = bySrc.get(img.src);
      if (!known) bySrc.set(img.src, { src: img.src, caption: asString(img.caption), owners: [e] });
      else {
        if (!known.owners.includes(e)) known.owners.push(e);
        known.caption ||= asString(img.caption);
      }
    }
  }
  return [...bySrc.values()];
}

const asImage = (t: Tile): ImageRef => ({ src: t.src, ...(t.caption ? { caption: t.caption } : {}) });

const MAX_OWNERS = 3;

const BoardTile = memo(function BoardTile({ tile, onView, onAttach, onDrag, onDragEnd }: {
  tile: Tile; onView: (src: string) => void; onAttach: (image: ImageRef, id: string) => void; onDrag: (e: DragEvent, image: ImageRef) => void; onDragEnd: () => void;
}) {
  const [missing, setMissing] = useState(false);
  const owners = tile.owners.map((e) => e.id);
  return (
    <figure className="insp-tile" draggable onDragStart={(e) => onDrag(e, asImage(tile))} onDragEnd={onDragEnd}>
      <button type="button" className="insp-tile-img" aria-label={tile.caption || `View image of ${asString(tile.owners[0].name)}`} onClick={() => onView(tile.src)}>
        {missing
          ? <span className="insp-missing meta"><Icon name="Image" size="lg" />Image cannot be loaded</span>
          : <img src={mediaUrl(tile.src)} alt={tile.caption} loading="lazy" draggable={false} onError={() => setMissing(true)} />}
        {tile.caption && <span className="insp-caption meta">{tile.caption}</span>}
      </button>
      {/* A picture on several entries does not say which of them is meant. */}
      {owners.length === 1 && <EntityActions id={owners[0]} className="ent-quiet is-corner" />}
      <figcaption className="row gap-1">
        <span className="row wrap gap-1 grow">
          {owners.slice(0, MAX_OWNERS).map((id) => <EntityChip key={id} id={id} />)}
          {owners.length > MAX_OWNERS && <span className="meta">+{owners.length - MAX_OWNERS}</span>}
        </span>
        <EntityPicker to="any" value={[]} exclude={owners} allowCreate={false} placeholder="Attach to…" onChange={([id]) => { if (id) onAttach(asImage(tile), id); }}
          trigger={(p) => <Button variant="ghost" size="sm" className="insp-attach" {...p}>Attach to…</Button>} />
      </figcaption>
    </figure>
  );
});

/** Shown while a tile is dragged: recent targets take the picture directly, "Attach to…" asks which entry. */
function AttachBar({ recent, onEntry, onAsk }: { recent: string[]; onEntry: (id: string) => void; onAsk: (el: HTMLElement) => void }) {
  const [over, setOver] = useState('');
  const zone = (key: string, run: (el: HTMLElement) => void) => ({
    className: cx('insp-target', over === key && 'is-over'),
    onDragOver: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; if (over !== key) setOver(key); },
    onDragLeave: () => setOver(''),
    onDrop: (e: DragEvent<HTMLElement>) => { e.preventDefault(); e.stopPropagation(); setOver(''); run(e.currentTarget); },
  });
  return (
    <div className="insp-attachbar">
      <div {...zone('ask', onAsk)}><Icon name="Link2" /><span className="strong">Attach to…</span></div>
      {recent.map((id) => <div key={id} {...zone(id, () => onEntry(id))}><EntityChip id={id} /></div>)}
    </div>
  );
}

function JobRow({ job, imports }: { job: Job; imports: Imports }) {
  return (
    <div className="insp-job">
      <img src={job.preview} alt="" />
      <span className="grow truncate">{job.name}</span>
      {job.state === 'waiting' && <span className="meta">Waiting</span>}
      {job.state === 'busy' && <span className="row meta"><Spinner size="sm" />Adding</span>}
      {job.state === 'done' && <span className="row meta insp-ok"><Icon name="Check" size="sm" />Added</span>}
      {job.state === 'failed' && (
        <>
          <span className="meta insp-failed">Not added</span>
          <Button size="sm" onClick={() => imports.retry(job)}>Try again</Button>
          <IconButton icon="X" size="sm" label="Dismiss" onClick={() => imports.dismiss(job)} />
        </>
      )}
    </div>
  );
}

const ownDrag = (e: DragEvent): boolean => e.dataTransfer.types.includes(DRAG_TYPE);
const canTake = (e: DragEvent): boolean => !ownDrag(e) && (e.dataTransfer.types.includes('Files') || e.dataTransfer.types.includes('text/uri-list'));

export function BoardTab({ imports, bar }: { imports: Imports; /** The place in the page's toolbar where the search and filters go. */ bar: HTMLElement | null }) {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const [saved, setSaved] = usePref<Partial<State> | null>('insp.board', null);
  const state = useMemo(() => revive(saved), [saved]);
  const set = (patch: Partial<State>) => setSaved({ ...state, ...patch });
  const [savedSize, setSize] = usePref<number>('insp.tile', SIZE.start);
  const size = clamp(asNumber(savedSize) ?? SIZE.start, SIZE.min, SIZE.max);
  const [recent, setRecent] = usePref<string[]>('insp.recent', []);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [over, setOver] = useState(false);
  const [dragged, setDragged] = useState<ImageRef | null>(null);
  const [asking, setAsking] = useState<{ image: ImageRef; anchor: HTMLElement } | null>(null);

  // `activeBranch` is a dependency because isVisible reads it from the store.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pictured = useMemo(() => [...index.byId.values()].filter((e) => e.status !== 'cut' && imagesOf(e).length > 0 && isVisible(e)), [index, activeBranch]);
  const inspirations = useMemo(() => pictured.filter((e) => e.type === 'inspirations'), [pictured]);
  const pool = state.source === 'all' ? pictured : inspirations;
  const total = useMemo(() => tilesOf(pool).length, [pool]);
  const tiles = useMemo(() => {
    const entries = pool.filter((e) => (state.source !== 'all' || !state.types.length || state.types.includes(e.type))
      && (!state.tags.length || state.tags.some((t) => asStrings(e.tags).includes(t)))
      && (!state.entries.length || state.entries.includes(e.id))
      && matches(e, query));
    entries.sort(state.sort === 'name' ? (a, b) => asString(a.name).localeCompare(asString(b.name)) : (a, b) => asString(b.createdAt).localeCompare(asString(a.createdAt)));
    return tilesOf(entries);
  }, [pool, state, query]);
  const filtering = !!search || state.tags.length + state.entries.length + (state.source === 'all' ? state.types.length : 0) > 0;
  const clear = () => { setSearch(''); set({ types: [], tags: [], entries: [] }); };
  const blank = useMemo(() => index.byType.inspirations.filter((e) => asString(e.kind) === 'image' && e.status !== 'cut' && !imagesOf(e).length), [index]);

  const latest = useRef(tiles);
  latest.current = tiles;
  const view = useCallback((src: string) => {
    const list = latest.current;
    openLightbox(list.map(asImage), Math.max(0, list.findIndex((t) => t.src === src)));
  }, []);

  const recentRef = useRef(recent);
  recentRef.current = recent;
  const attach = useCallback((image: ImageRef, id: string) => {
    void attachImage(image, id);
    setRecent([id, ...recentRef.current.filter((x) => x !== id)].slice(0, RECENT));
  }, [setRecent]);
  const onDrag = useCallback((e: DragEvent, image: ImageRef) => {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(DRAG_TYPE, image.src);
    // Changing the page in the same tick as dragstart makes Chrome give up on the drag.
    setTimeout(() => setDragged(image), 0);
  }, []);
  const onDragEnd = useCallback(() => { setTimeout(() => setDragged(null), 0); }, []);
  const closeAsk = useCallback(() => setAsking(null), []);

  const takeUrls = useCallback(async (urls: string[], picture = false) => {
    for (const url of urls) {
      if (url.startsWith('data:')) {
        const blob = await fetch(url).then((r) => r.blob()).catch(() => null);
        if (blob) imports.take([new File([blob], 'image.png', { type: blob.type })]);
        continue;
      }
      const e = await addUrl(url, picture);
      if (e) toast(`Added "${asString(e.name)}"${e.kind === 'link' ? ' to links' : ''}`, { tone: 'ok', action: { label: 'Open full view', run: () => openEntity(e.id) } });
    }
  }, [imports]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || !e.clipboardData || at?.closest('input, textarea, [contenteditable], .drawer, [role="dialog"]')) return;
      const urls = urlsIn(e.clipboardData.getData('text/plain'));
      const files = [...e.clipboardData.files];
      if (urls.length) void takeUrls(urls);
      else if (files.length) imports.take(files);
      else return;
      e.preventDefault();
    };
    // A file dropped just outside the board would otherwise replace the whole app with that file.
    const guard = (e: globalThis.DragEvent) => { if (!e.defaultPrevented && e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    document.addEventListener('paste', onPaste);
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      document.removeEventListener('paste', onPaste);
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, [imports, takeUrls]);

  const onDrop = (e: DragEvent) => {
    setOver(false);
    if (!canTake(e)) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    if (files.length) { imports.take(files); return; }
    const url = urlFromDrop(e.dataTransfer);
    // The address came from an <img>, so it is a picture whatever its ending.
    if (url) void takeUrls([url], /<img\b/i.test(e.dataTransfer.getData('text/html')));
  };

  const types = COLLECTIONS.filter((c) => pictured.some((e) => e.type === c.key));
  const zone = (
    <div className="insp-zone">
      <Icon name="ImagePlus" size="xl" />
      <p className="title">Drop images here</p>
      <Button onClick={() => chooseImages(imports.take)}>or choose files</Button>
    </div>
  );
  return (
    <div className="insp-board"
      onDragOver={(e) => { if (canTake(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!over) setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={onDrop}
    >
      <div className="insp-board-scroll">
        {pictured.length > 0 && bar && createPortal(<>
          <SearchInput value={search} onChange={setSearch} placeholder="Search images" />
          <SegmentedControl label="Images from" value={state.source} onChange={(source) => set({ source })} options={[{ value: 'inspirations', label: 'Inspiration' }, { value: 'all', label: 'All entries' }]} />
          {state.source === 'all' && <FilterMenu label="Collection" options={types.map((c) => ({ value: c.key, label: c.plural, hue: c.hue }))} value={state.types} onChange={(v) => set({ types: v })} />}
          <FilterMenu label="Tags" options={tagsOf(pool).map((t) => ({ value: t, label: t }))} value={state.tags} onChange={(tags) => set({ tags })} />
          <EntityFilter label="Belongs to" to={state.source === 'all' ? types.map((c): CollectionKey => c.key) : ['inspirations']} value={state.entries} onChange={(entries) => set({ entries })} />
          {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
          <span className="spacer" />
          <span className="meta">{tiles.length === total ? plural(total, 'image') : `${tiles.length} of ${total}`}</span>
          <Select size="sm" label="Sort by" value={state.sort} options={[{ value: 'new', label: 'Newest first' }, { value: 'name', label: 'Name' }]} onChange={(v) => set({ sort: v === 'name' ? 'name' : 'new' })} />
          <label className="insp-size" title="Image size"><Icon name="Image" size="sm" /><input type="range" aria-label="Image size" min={SIZE.min} max={SIZE.max} step={1} value={size} onChange={(e) => setSize(Number(e.target.value))} /></label>
        </>, bar)}
        {imports.jobs.length > 0 && <div className="insp-jobs" role="status">{imports.jobs.map((j) => <JobRow key={j.key} job={j} imports={imports} />)}</div>}
        {total === 0 ? zone
          : tiles.length === 0 ? <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />
            : (
              <div className="insp-masonry" style={{ columnWidth: `${size}rem` }}>
                {tiles.map((t) => <BoardTile key={t.src} tile={t} onView={view} onAttach={attach} onDrag={onDrag} onDragEnd={onDragEnd} />)}
              </div>
            )}
        {blank.length > 0 && <div className="row wrap gap-1 insp-blank"><span className="meta">Without a picture</span>{blank.map((e) => <EntityChip key={e.id} id={e.id} />)}</div>}
      </div>
      {over && <div className="insp-over"><Icon name="ImagePlus" size="xl" /><span className="title">Drop images here</span></div>}
      {(dragged || asking) && (
        <AttachBar recent={recent.filter((id) => index.byId.has(id))} onEntry={(id) => { if (dragged) attach(dragged, id); }}
          onAsk={(anchor) => { if (dragged) setAsking({ image: dragged, anchor }); }} />
      )}
      <Popover open={!!asking} onClose={closeAsk} anchor={asking?.anchor ?? null} width="22rem" label="Attach to">
        {asking && <EntityPickerPanel to="any" value={[]} allowCreate={false} placeholder="Attach to…" onClose={closeAsk} onChange={([id]) => { if (id) attach(asking.image, id); }} />}
      </Popover>
    </div>
  );
}
