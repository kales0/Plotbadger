import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Entity, Hue } from '../../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTIONS } from '../../shared/schema.ts';
import { createAndOpen } from '../entity/create.tsx';
import { searchEntities } from '../entity/EntityPicker.tsx';
import { usePlainText } from '../entity/Markdown.tsx';
import { EntityTile } from '../entity/Silhouette.tsx';
import { showOnPage } from '../lib/home.ts';
import { getPref, setPref, usePref } from '../lib/prefs.ts';
import { navigate, useRoute } from '../lib/router.ts';
import { switchProject, useBadger } from '../lib/store.ts';
import { toggleTheme } from '../lib/theme.ts';
import { asString, asStrings, matchScore } from '../lib/util.ts';
import { IconTile } from '../ui/Chip.tsx';
import { Modal } from '../ui/Modal.tsx';
import { SearchInput } from '../ui/Inputs.tsx';
import { SECTIONS } from '../views/registry.tsx';
import { closePalette, usePalette } from './palette.ts';

interface Entry { key: string; section: string; icon: string; hue: Hue; label: string; detail?: string; entity?: Entity; run: () => void }

const MAX_RECENT = 12;
const RECENT = 'recent';
const NONE: string[] = [];

/** Puts an entry first among the recent ones of the current project. */
function remember(id: string): void {
  const recent = asStrings(getPref<string[]>(RECENT, NONE));
  if (recent[0] !== id) setPref(RECENT, [id, ...recent.filter((x) => x !== id)].slice(0, MAX_RECENT));
}

/** Remembers the entries last opened in the side panel, for the palette's empty state. Those chosen in the palette are added there. */
export function useTrackRecent(): void {
  const { sel, slug } = useRoute();
  useEffect(() => { if (sel && useBadger.getState().entities[sel]) remember(sel); }, [sel, slug]);
}

function EntryDetail({ text }: { text: string }) {
  return <span className="meta truncate pal-detail">{usePlainText(text)}</span>;
}

function useEntries(query: string): Entry[] {
  const index = useBadger((s) => s.index);
  const projects = useBadger((s) => s.projects);
  const slug = useBadger((s) => s.slug);
  const [saved] = usePref<string[]>(RECENT, NONE);
  return useMemo(() => {
    const q = query.trim();
    const recent = asStrings(saved);
    const entity = (section: string) => (id: string): Entry[] => {
      const e = index.byId.get(id);
      const def = e && COLLECTION_BY_KEY[e.type];
      // Choosing an entry goes to it on its own page, where it can be read among the entries around it.
      return e ? [{ key: `e-${id}`, section, icon: def?.icon ?? 'Circle', hue: def?.hue ?? 'slate', label: asString(e.name) || id, detail: asString(e.summary) || def?.singular, entity: e, run: () => { remember(id); showOnPage(e); } }] : [];
    };
    const views = SECTIONS.flatMap((s) => [...s.tabs, ...s.more].map((v): Entry & { score: number } => {
      const label = `${s.label} · ${v.label}`;
      // A page's own name counts for more than the section it is in.
      return { key: `v-${v.id}`, section: 'Go to', icon: v.icon, hue: v.hue, label, run: () => navigate(v.id), score: Math.max(matchScore(q, v.label), matchScore(q, label) * 0.7) };
    }));
    if (!q) return [...recent.flatMap(entity('Recent')), ...views];
    const wantsNew = /^(new|add|create)\b/i.test(q);
    const rest = q.replace(/^(new|add|create)\s*/i, '');
    const creates = COLLECTIONS.map((c): Entry & { score: number } => ({
      key: `n-${c.key}`, section: 'Create', icon: 'Plus', hue: c.hue, label: `New ${c.singular.toLowerCase()}…`, run: () => { void createAndOpen(c.key); },
      score: wantsNew ? (rest ? matchScore(rest, c.singular) : 1) : matchScore(q, c.singular) * 0.8,
    })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
    const commands = [
      { key: 'x-theme', section: 'Commands', icon: 'Moon', hue: 'slate' as Hue, label: 'Switch light / dark theme', run: toggleTheme },
      ...projects.filter((p) => p.slug !== slug).map((p) => ({ key: `p-${p.slug}`, section: 'Commands', icon: 'FolderOpen', hue: 'slate' as Hue, label: `Open project: ${p.title || p.slug}`, run: () => switchProject(p.slug) })),
    ].filter((x) => matchScore(q, x.label) > 0);
    const found = searchEntities(q, 'any', index.byType, 30).flatMap((e) => entity('Entries')(e.id));
    const jump = views.filter((v) => v.score > 0).sort((a, b) => b.score - a.score);
    const idea: Entry = { key: 'idea', section: 'Create', icon: 'StickyNote', hue: 'peach', label: `Capture idea: ${q}`, run: () => { void createAndOpen('ideas', { name: q, state: 'new' }); } };
    // Lead with whichever kind answers best, so "timeline" + Enter opens the timeline.
    const strongView = (jump[0]?.score ?? 0) >= 80;
    jump.splice(strongView ? 6 : 10); // ten is enough for every page of one section
    if (wantsNew) return [...creates, ...found, ...jump];
    return [...(strongView ? [...jump, ...found] : [...found, ...jump]), ...creates.slice(0, 3), ...commands, idea];
  }, [query, index, projects, slug, saved]);
}

function PaletteBody() {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const entries = useEntries(query);
  const list = useRef<HTMLDivElement>(null);
  const at = Math.min(active, Math.max(0, entries.length - 1));
  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at]);

  const run = (e: Entry | undefined) => { if (e) { closePalette(); e.run(); } };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') setActive((at + 1) % Math.max(1, entries.length));
    else if (e.key === 'ArrowUp') setActive((at - 1 + entries.length) % Math.max(1, entries.length));
    else if (e.key === 'Enter') run(entries[at]);
    else return;
    e.preventDefault();
  };
  return (
    <>
      <SearchInput autoFocus value={query} onChange={(q) => { setQuery(q); setActive(0); }} onKeyDown={onKeyDown} placeholder="Search entries and views, or type “new character”…" className="pal-search" />
      <div className="pal-list" role="listbox" ref={list}>
        {entries.map((e, i) => (
          <div key={e.key}>
            {entries[i - 1]?.section !== e.section && <div className="label pal-heading">{e.section}</div>}
            <button type="button" role="option" aria-selected={i === at} data-active={i === at} tabIndex={-1} className="ent-option" onPointerMove={() => { if (i !== at) setActive(i); }} onClick={() => run(e)}>
              {e.entity ? <EntityTile entity={e.entity} /> : <IconTile icon={e.icon} hue={e.hue} size="sm" />}
              <span className="truncate pal-label">{e.label}</span>
              {e.detail && <EntryDetail text={e.detail} />}
            </button>
          </div>
        ))}
        {entries.length === 0 && <p className="meta ent-picker-none">Nothing found.</p>}
      </div>
    </>
  );
}

/** Ctrl+K: jump to anything, create anything. */
export function CommandPalette() {
  const open = usePalette((s) => s.open);
  return <Modal open={open} onClose={closePalette} size="lg" className="pal"><PaletteBody /></Modal>;
}
