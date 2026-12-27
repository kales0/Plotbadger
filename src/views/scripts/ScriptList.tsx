// Every script at its place in the story: act by act, beat by beat, in telling order.

import { memo, useDeferredValue, useMemo, useState } from 'react';
import { orderedBeats } from '../../../shared/access.ts';
import { MATURITY } from '../../../shared/schema.ts';
import type { Beat, CollectionKey, Entity } from '../../../shared/types.ts';
import { ChangeChip, EntityActions, EntityChip, EntityLink, quickCreate, ReviewDot, useFlash } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useMarks } from '../../lib/changes.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate } from '../../lib/router.ts';
import { byName, useIndex, useBadger } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, plural } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { FocusSplit } from '../../shell/FocusControl.tsx';
import { Badge, Button, Chip, Icon, IconButton, Menu, SearchInput } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { lineText, measure } from './lines.ts';

/** Ask for a name, create the script (at a beat, if given) and go to it. */
export async function startScript(beat?: Beat): Promise<void> {
  const places = asStrings(beat?.locations);
  const preset: Preset = beat ? {
    name: beat.name, beat: beat.id,
    ...(places.length === 1 ? { location: places[0] } : {}),
    ...(beat.branches?.length ? { branches: beat.branches } : {}),
  } : {};
  const made = await quickCreate('scripts', preset);
  if (made) navigate('scripts', made.id);
}

const Row = memo(function Row({ script, selected, faded }: { script: Entity; selected: boolean; faded?: boolean }) {
  const flash = useFlash(script.id);
  const size = useMemo(() => measure(script.lines), [script.lines]);
  const start = useMemo(() => asRows(script.lines).map(lineText).filter(Boolean).slice(0, 3).join(' '), [script.lines]) || asString(script.summary);
  const place = asString(script.location);
  const open = () => navigate('scripts', script.id);
  return (
    <div className={cx('scr-item', selected && 'is-selected', flash && 'flash', script.status === 'cut' && 'is-cut', faded && 'is-unfocused')} onClick={(e) => { if (!(e.target as Element).closest('button')) open(); }}>
      <div className="row">
        <button type="button" className="scr-item-name ent-name" aria-current={selected || undefined} onClick={open}>{asString(script.name) || script.id}</button>
        <EntityActions id={script.id} className="ent-quiet is-over" />
        <ReviewDot id={script.id} />
        <span className="meta scr-item-count">{size.lines ? plural(size.words, 'word') : 'Empty'}</span>
      </div>
      {start && <p className="meta clamp-2">{start}</p>}
      {place && <div className="row"><EntityChip id={place} outline /></div>}
    </div>
  );
});

const TYPES: CollectionKey[] = ['scripts'];

interface ListState { status: string[]; who: string[]; where: string[]; bare: boolean; cut: boolean }
const DEFAULTS: ListState = { status: [], who: [], where: [], bare: true, cut: false };

export function ScriptList({ scripts, selected }: { scripts: Entity[]; selected?: string }) {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const [saved, setSaved] = usePref<Partial<ListState>>('scr.list', DEFAULTS);
  const [closed, setClosed] = usePref<string[]>('scr.list.closed', []);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim().toLowerCase());
  const state: ListState = {
    status: asStrings(saved.status), who: asStrings(saved.who), where: asStrings(saved.where), bare: saved.bare !== false, cut: saved.cut === true,
  };
  const { status, who, where, bare, cut } = state;
  const update = (patch: Partial<ListState>) => setSaved({ ...state, ...patch });
  const nameOf = (id: string) => asString(index.byId.get(id)?.name) || id;

  const beats = useMemo(() => orderedBeats(index, branch), [index, branch]);
  const acts = useMemo(() => {
    const placed = beats.map((beat) => {
      let act = asString(beat.act);
      let depth = 0;
      let up = index.byId.get(asString(beat.parent));
      for (const seen = new Set([beat.id]); up && !seen.has(up.id); up = index.byId.get(asString(up.parent))) {
        seen.add(up.id);
        depth++;
        act ||= asString(up.act);
      }
      return { beat, act, depth: Math.min(depth, 3) };
    });
    const groups = new Map<string, typeof placed>();
    for (const p of placed) groups.set(p.act, [...(groups.get(p.act) ?? []), p]);
    return [...groups];
  }, [beats, index]);

  const speakers = (s: Entity) => asRows(s.lines).map((l) => asString(l.speaker)).filter(Boolean);
  const words = query.split(/\s+/).filter(Boolean);
  const shown = scripts.filter((s) => {
    if (s.status === 'cut' && !cut) return false;
    if (status.length && !status.includes(asString(s.status) || 'seed')) return false;
    if (where.length && !where.includes(asString(s.location))) return false;
    if (who.length && !speakers(s).some((x) => who.includes(x))) return false;
    if (!words.length) return true;
    const all = [s.name, s.summary, nameOf(asString(s.beat)), nameOf(asString(s.location)), ...speakers(s).map(nameOf), ...asRows(s.lines).flatMap((l) => [lineText(l), l.note])]
      .map(asString).join('\n').toLowerCase();
    return words.every((w) => all.includes(w));
  }).sort(byName);

  const count = status.length + who.length + where.length + (cut ? 1 : 0);
  const narrowed = count > 0 || words.length > 0;
  const known = new Set(beats.map((b) => b.id));
  const at = new Map<string, Entity[]>();
  for (const s of shown) {
    const beat = asString(s.beat);
    const key = !beat ? '' : known.has(beat) ? beat : '?';
    at.set(key, [...(at.get(key) ?? []), s]);
  }

  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const names = (ids: string[]) => [...new Set(ids.filter(Boolean))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const cast = names(scripts.flatMap(speakers));
  const places = names(scripts.map((s) => asString(s.location)));
  const clear = () => { setSearch(''); update({ status: [], who: [], where: [], cut: false }); };
  const filters = (): MenuItem[] => [
    ...(count ? [{ label: 'Clear filters', icon: 'X', onSelect: clear }, 'divider' as const] : []),
    { label: 'Show beats without a script', checked: bare, keepOpen: true, onSelect: () => update({ bare: !bare }) },
    ...(scripts.some((s) => s.status === 'cut') ? [{ label: 'Show cut scripts', checked: cut, keepOpen: true, onSelect: () => update({ cut: !cut }) }] : []),
    { heading: 'Status' },
    ...MATURITY.filter((m) => m.value !== 'cut').map((m) => ({ label: <Chip hue={m.hue}>{m.label}</Chip>, checked: status.includes(m.value), keepOpen: true, onSelect: () => update({ status: flip(status, m.value) }) })),
    ...(cast.length ? [{ heading: 'Who speaks' }, ...cast.map((id) => ({ label: nameOf(id), checked: who.includes(id), keepOpen: true, onSelect: () => update({ who: flip(who, id) }) }))] : []),
    ...(places.length ? [{ heading: 'Where' }, ...places.map((id) => ({ label: nameOf(id), checked: where.includes(id), keepOpen: true, onSelect: () => update({ where: flip(where, id) }) }))] : []),
  ];

  const focus = useViewFocus();
  // The list is the story in order. An act or beat in focus is brought to the top, as on every page. The Changes
  // switch moves nothing: what changed is marked where it stands, and the rest fades.
  const split = focus.active && !focus.changes;
  const marks = useMarks();
  /** Carries a change that is not reviewed yet, in the act or beat in focus if there is one. */
  const changed = (id: string): boolean => marks.live.has(id) && focus.level(id) !== 'out';
  /** Beats with their scripts come together: with only changes in view, a script that changed keeps its beat from fading. */
  const holds = (beat: string): boolean => (focus.changes ? [beat, ...(at.get(beat) ?? []).map((s) => s.id)].some(changed) : focus.beats.has(beat));
  /** Whether a script stands back: out of the focus, or with the Changes switch not changed. */
  const away = (id: string): boolean => (focus.changes ? !changed(id) : focus.level(id) === 'out');
  /** Part of the list: what is in focus, or the rest. Without a focus, and with the Changes switch, the rest is everything. */
  const loose = (key: string, title: string, upper: boolean) => {
    const here = (at.get(key) ?? []).filter((s) => (split && focus.level(s.id) !== 'out') === upper);
    const items = split ? focus.sort(here) : here;
    return items.length > 0 && (
      <section key={`${key}|${upper}`} className="scr-act">
        <header className={cx('scr-act-head', focus.active && !upper && (split || items.every((s) => away(s.id))) && 'is-unfocused')}><span className="strong muted">{title}</span><span className="meta">{items.length}</span></header>
        {items.map((s) => <Row key={s.id} script={s} selected={s.id === selected} faded={focus.active && away(s.id)} />)}
      </section>
    );
  };
  const inOrder = (upper: boolean) => acts.map(([act, list]) => {
    const rows = list.filter(({ beat }) => (at.has(beat.id) || (bare && !narrowed)) && (split && holds(beat.id)) === upper);
    if (!rows.length) return null;
    // With the Changes switch an act fades when nothing in it changed, the act included.
    const quiet = split ? !act || focus.level(act) === 'out' : !(act && changed(act)) && !rows.some(({ beat }) => holds(beat.id));
    // An act can have beats in both parts, each with its own fold.
    const fold = upper ? `focus:${act}` : act;
    const folded = closed.includes(fold) && !narrowed;
    const total = rows.reduce((n, { beat }) => n + (at.get(beat.id)?.length ?? 0), 0);
    return (
      <section key={fold} className="scr-act">
        <header className={cx('scr-act-head', focus.active && !upper && quiet && 'is-unfocused')}>
          <button type="button" className="scr-fold" aria-expanded={!folded} aria-label={folded ? 'Expand' : 'Collapse'} onClick={() => setClosed(flip(closed, fold))}><Icon name="ChevronRight" size="sm" /></button>
          <span className="strong truncate">{act ? <EntityLink id={act} /> : <span className="muted">No act</span>}</span>
          {total > 0 && <span className="meta">{total}</span>}
        </header>
        {!folded && (
          <div className="scr-rail">
            {rows.map(({ beat, depth }) => {
              const items = at.get(beat.id) ?? [];
              const faded = (focus.changes ? !holds(beat.id) : focus.level(beat.id) === 'out') && !items.some((s) => s.id === selected);
              return (
                <div key={beat.id} className={cx('scr-beat', items.length > 0 && 'has-script', faded && 'is-unfocused')} style={depth ? { paddingLeft: `${1.5 + depth}rem` } : undefined}>
                  <div className="scr-beat-head">
                    <span className="meta truncate grow"><EntityLink id={beat.id} /></span>
                    <EntityActions id={beat.id} className="ent-quiet is-over" />
                    <ChangeChip id={beat.id} />
                    <IconButton icon="Plus" size="sm" className="scr-quiet" label={`New script for ${asString(beat.name)}`} onClick={() => { void startScript(beat); }} />
                  </div>
                  {items.map((s) => <Row key={s.id} script={s} selected={s.id === selected} faded={focus.changes && !faded && away(s.id)} />)}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  });
  const part = (upper: boolean) => [...inOrder(upper), loose('?', 'Beat cut or in another branch', upper), loose('', 'No beat', upper)].filter(Boolean);
  const upper = split ? part(true) : [];
  const lower = part(false);

  return (
    <div className="scr-list">
      <div className="scr-list-tools">
        <SearchInput value={search} onChange={setSearch} placeholder="Search scripts" />
        <Menu label="Filter scripts" items={filters} width="17rem" trigger={(p) => <Button variant="ghost" size="sm" icon="ListFilter" {...p}>Filter{count > 0 && <> <Badge solid>{count}</Badge></>}</Button>} />
      </div>
      {shown.length === 0 && narrowed && (
        <div className="scr-none"><p className="meta">No script matches.</p><Button size="sm" onClick={clear}>Clear search and filters</Button></div>
      )}
      {upper}
      {upper.length > 0 && lower.length > 0 && <FocusSplit text={focus.rest} />}
      {lower}
      <DeletedLine types={TYPES} />
    </div>
  );
}
