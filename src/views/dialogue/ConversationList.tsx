// Every conversation, stacked and grouped, readable without opening one.

import { Fragment, memo, useDeferredValue, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { orderedBeats } from '../../../shared/access.ts';
import { collectionOfId, MATURITY } from '../../../shared/schema.ts';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { EntityActions, EntityArt, EntityChip, EntityLink, EntityPicker, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusLevel, useViewFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate } from '../../lib/router.ts';
import { byName, createEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, matchScore, plural } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { focusRows, FocusSplit } from '../../shell/FocusControl.tsx';
import { Badge, Button, Chip, Icon, IconButton, IconTile, Menu, SearchInput, Select } from '../../ui/index.ts';
import type { MenuItem, TriggerProps } from '../../ui/index.ts';
import { REWARDS, WITH } from './kinds.ts';

/** Create a conversation with someone and go to it. */
export async function startConversation(character: string, preset: Partial<Entity> = {}): Promise<void> {
  const { entities, activeBranch, index } = useBadger.getState();
  const who = asString(entities[character]?.name);
  const base = who ? `Conversation with ${who}` : 'New conversation';
  const taken = new Set((index.byType.dialogues ?? []).map((d) => asString(d.name).toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  const made = await createEntity('dialogues', { ...preset, name, ...(character ? { character } : {}), ...(activeBranch ? { branches: [activeBranch] } : {}) }).catch(() => null);
  if (made) navigate('dialogue', made.id);
}

/** "New conversation": asks who with; a new character can be made on the spot. */
export function NewConversation({ trigger }: { trigger: (props: TriggerProps) => ReactNode }) {
  return <EntityPicker to={WITH} value={[]} placeholder="Who or what with? Search or type a new name…" onChange={(ids) => { if (ids[0]) void startConversation(ids[0]); }} trigger={trigger} />;
}

const TYPES: CollectionKey[] = ['dialogues'];

type GroupBy = 'character' | 'location' | 'act' | 'none';
type SortBy = 'story' | 'name' | 'size';
interface ListState { group: GroupBy; sort: SortBy; status: string[]; gives: string[]; where: string[]; cut: boolean }
const DEFAULTS: ListState = { group: 'character', sort: 'story', status: [], gives: [], where: [], cut: false };

const NOBODY: Record<GroupBy, string> = { character: 'No one chosen', location: 'No place set', act: 'No act', none: '' };

const Row = memo(function Row({ dialogue, selected, group }: { dialogue: Entity; selected: boolean; group: GroupBy }) {
  const flash = useFlash(dialogue.id);
  const faded = useFocusLevel(dialogue.id) === 'out';
  const purpose = usePlainText(asString(dialogue.purpose) || dialogue.summary);
  const who = asString(dialogue.character);
  const where = asString(dialogue.location);
  const when = asString(dialogue.beat);
  const count = asRows(dialogue.nodes).length;
  const open = () => navigate('dialogue', dialogue.id);
  return (
    <div className={cx('dlg-item', selected && 'is-selected', flash && 'flash', dialogue.status === 'cut' && 'is-cut', faded && 'is-unfocused')}
      onClick={(e) => { if (!(e.target as Element).closest('button')) open(); }}>
      <div className="row">
        <button type="button" className="dlg-item-name ent-name" aria-current={selected || undefined} onClick={open}>{asString(dialogue.name) || dialogue.id}</button>
        <EntityActions id={dialogue.id} className="ent-quiet is-over" />
        <ReviewDot id={dialogue.id} />
        <span className="meta dlg-item-count">{plural(count, 'exchange')}</span>
      </div>
      {purpose && <p className="meta clamp-2">{purpose}</p>}
      <div className="row wrap gap-1">
        {group !== 'character' && who && <EntityChip id={who} outline />}
        {group !== 'location' && where && <EntityChip id={where} outline />}
        {when && <EntityChip id={when} outline />}
      </div>
    </div>
  );
});

export function ConversationList({ dialogues, selected }: { dialogues: Entity[]; selected?: string }) {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const [saved, setSaved] = usePref<Partial<ListState>>('dlg.list', DEFAULTS);
  const [closed, setClosed] = usePref<string[]>('dlg.list.closed', []);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search.trim());
  const state: ListState = { ...DEFAULTS, ...saved, status: asStrings(saved.status), gives: asStrings(saved.gives), where: asStrings(saved.where) };
  const update = (patch: Partial<ListState>) => setSaved({ ...state, ...patch });

  const beats = useMemo(() => orderedBeats(index, branch), [index, branch]);
  const rank = useMemo(() => new Map(beats.map((b, i) => [b.id, i])), [beats]);
  const nameOf = (id: string) => asString(index.byId.get(id)?.name) || id;
  const actOf = (d: Entity): string => {
    let b = index.byId.get(asString(d.beat));
    for (let i = 0; b && i < 20; i++) { if (asString(b.act)) return asString(b.act); b = index.byId.get(asString(b.parent)); }
    return '';
  };
  const actOrder = (id: string) => { const o = index.byId.get(id)?.order; return typeof o === 'number' ? o : 1e9; };

  const { group, sort, status, gives, where, cut } = state;
  const text = (d: Entity): string => [
    d.name, nameOf(asString(d.character)), nameOf(asString(d.location)), nameOf(asString(d.beat)), d.purpose, d.summary, d.body,
    ...asRows(d.nodes).flatMap((n) => [n.prompt, n.response, n.note, ...[...asStrings(n.requires), ...asStrings(n.gives)].map(nameOf)]),
  ].map(asString).join(' \n ').toLowerCase();
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const focus = useViewFocus();
  const shown = focus.sort(dialogues.filter((d) => {
    if (d.status === 'cut' && !cut && !status.includes('cut')) return false;
    if (status.length && !status.includes(asString(d.status) || 'seed')) return false;
    if (where.length && !where.includes(asString(d.location))) return false;
    if (gives.length) {
      const types = new Set(asRows(d.nodes).flatMap((n) => asStrings(n.gives)).map((id) => collectionOfId(id)?.key as string));
      if (!gives.some((g) => types.has(g))) return false;
    }
    if (!words.length) return true;
    if (matchScore(query, asString(d.name))) return true;
    const all = text(d);
    return words.every((w) => all.includes(w));
  }).sort((a, b) => {
    if (sort === 'name') return byName(a, b);
    if (sort === 'size') return asRows(b.nodes).length - asRows(a.nodes).length || byName(a, b);
    return (rank.get(asString(a.beat)) ?? 1e9) - (rank.get(asString(b.beat)) ?? 1e9) || byName(a, b);
  }));

  const keyOf = (d: Entity): string => (group === 'none' ? '' : group === 'act' ? actOf(d) : asString(d[group]));
  const byKey = new Map<string, Entity[]>();
  for (const d of shown) byKey.set(keyOf(d), [...(byKey.get(keyOf(d)) ?? []), d]);
  // Conversations are in focus order already, so the first of a group says how close the group is.
  const close = (items: Entity[]) => focus.rank(items[0].id);
  const groups = [...byKey].sort(([a, x], [b, y]) => {
    if (close(x) !== close(y)) return close(x) - close(y);
    if (!a || !b) return a ? -1 : b ? 1 : 0;
    return group === 'act' ? actOrder(a) - actOrder(b) || nameOf(a).localeCompare(nameOf(b)) : nameOf(a).localeCompare(nameOf(b));
  });

  const cutGroup = focus.active && group !== 'none' ? groups.findIndex(([, items]) => close(items) === 2) : -1;

  const places = [...new Set(dialogues.map((d) => asString(d.location)).filter(Boolean))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const count = status.length + gives.length + where.length + (cut ? 1 : 0);
  const cutCount = dialogues.filter((d) => d.status === 'cut').length;
  const filters = (): MenuItem[] => [
    ...(count ? [{ label: 'Clear filters', icon: 'X', onSelect: () => update({ status: [], gives: [], where: [], cut: false }) }, 'divider' as const] : []),
    { heading: 'Gives' },
    ...REWARDS.map((r) => ({ label: r.label, checked: gives.includes(r.type), keepOpen: true, onSelect: () => update({ gives: flip(gives, r.type) }) })),
    { heading: 'Status' },
    ...MATURITY.filter((m) => m.value !== 'cut').map((m) => ({ label: <Chip hue={m.hue}>{m.label}</Chip>, checked: status.includes(m.value), keepOpen: true, onSelect: () => update({ status: flip(status, m.value) }) })),
    ...(cutCount ? [{ label: 'Show cut conversations', checked: cut, keepOpen: true, onSelect: () => update({ cut: !cut }) }] : []),
    ...(places.length ? [{ heading: 'Where' }, ...places.map((id) => ({ label: nameOf(id), checked: where.includes(id), keepOpen: true, onSelect: () => update({ where: flip(where, id) }) }))] : []),
  ];

  return (
    <div className="dlg-list">
      <div className="dlg-list-tools">
        <SearchInput value={search} onChange={setSearch} placeholder="Search conversations" />
        <div className="row wrap gap-1">
          <Select size="sm" label="Group by" value={group} onChange={(v) => update({ group: v as GroupBy })}
            options={[{ value: 'character', label: 'By character' }, { value: 'location', label: 'By place' }, { value: 'act', label: 'By act' }, { value: 'none', label: 'No grouping' }]} />
          <Select size="sm" label="Sort by" value={sort} onChange={(v) => update({ sort: v as SortBy })}
            options={[{ value: 'story', label: 'Story order' }, { value: 'name', label: 'Name' }, { value: 'size', label: 'Most exchanges' }]} />
          <Menu label="Filter conversations" items={filters} width="16rem" trigger={(p) => <Button variant="ghost" size="sm" icon="ListFilter" {...p}>Filter{count > 0 && <> <Badge solid>{count}</Badge></>}</Button>} />
        </div>
      </div>
      {shown.length === 0 && (
        <div className="dlg-none">
          <p className="meta">No conversation matches.</p>
          <Button size="sm" onClick={() => { setSearch(''); update({ status: [], gives: [], where: [], cut: false }); }}>Clear search and filters</Button>
        </div>
      )}
      {groups.map(([key, items], n) => {
        const def = key ? collectionOfId(key) : undefined;
        const id = `${group}:${key}`;
        const folded = closed.includes(id) && !query;
        const rows = focusRows(items, focus, (d) => <Row key={d.id} dialogue={d} selected={d.id === selected} group={group} />);
        if (group === 'none') return <div key="all" className="dlg-group">{rows}</div>;
        return (
          <Fragment key={id}>
          {n > 0 && n === cutGroup && <FocusSplit text={focus.rest} />}
          <section className="dlg-group">
            <header className="dlg-group-head">
              <button type="button" className="dlg-fold" aria-expanded={!folded} aria-label={folded ? 'Expand' : 'Collapse'} onClick={() => setClosed(flip(closed, id))}><Icon name="ChevronRight" size="sm" /></button>
              {/* A person or a place is known by its picture, as on its own page. */}
              {key && group !== 'act' && index.byId.has(key)
                ? <EntityArt id={key} shape={group === 'character' ? 'tall' : 'wide'} fixed className="dlg-group-art" />
                : <IconTile icon={def?.icon ?? (group === 'character' ? 'UserRound' : group === 'location' ? 'MapPin' : 'Columns3')} hue={def?.hue ?? 'slate'} size="sm" />}
              <span className="strong truncate">{key ? <EntityLink id={key} /> : <span className="muted">{NOBODY[group]}</span>}</span>
              <span className="meta">{items.length}</span>
              <span className="spacer" />
              {group !== 'act' && key && (group === 'character'
                ? <IconButton icon="Plus" size="sm" className="dlg-quiet" label={`New conversation with ${nameOf(key)}`} onClick={() => { void startConversation(key); }} />
                : <EntityPicker to={WITH} value={[]} placeholder="Who or what with? Search or type a new name…" onChange={(ids) => { if (ids[0]) void startConversation(ids[0], { [group]: key }); }}
                    trigger={(p) => <IconButton icon="Plus" size="sm" className="dlg-quiet" label={`New conversation at ${nameOf(key)}`} {...p} />} />)}
            </header>
            {!folded && rows}
          </section>
          </Fragment>
        );
      })}
      <DeletedLine types={TYPES} />
    </div>
  );
}
