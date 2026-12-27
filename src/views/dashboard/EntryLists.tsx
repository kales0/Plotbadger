// Cast and places as rows of pictures. A picture leads to the entry on its own page.

import { useMemo, useState } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef, FieldOption } from '../../../shared/schema.ts';
import { EntityArt, FieldSelect, quickCreate, ReviewDot, useFieldOptions } from '../../entity/index.ts';
import { focusTree, useViewFocus } from '../../lib/focus.ts';
import { showOnPage } from '../../lib/home.ts';
import { navigate } from '../../lib/router.ts';
import { patchEntity, useCollection } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { Button, IconButton, Section } from '../../ui/index.ts';

export const fieldOf = (type: CollectionKey, key: string): FieldDef => COLLECTION_BY_KEY[type].fields.find((f) => f.key === key)!;
export const live = (list: Entity[]) => list.filter((e) => e.status !== 'cut');

/** Place among the choices of the field; anything else goes last. */
export function rank(options: FieldOption[], value: unknown): number {
  const i = options.findIndex((o) => o.value === value);
  return i < 0 ? options.length : i;
}

/** A select field shown at the end of a line and changed right there. */
export function Pick({ e, field, always }: { e: Entity; field: string; always?: boolean }) {
  const value = asString(e[field]);
  const def = COLLECTION_BY_KEY[e.type].fields.find((f) => f.key === field);
  if (!def || (!value && !always)) return null;
  return <FieldSelect def={def} placeholder={def.label} value={value} onChange={(v) => { void patchEntity(e.id, { [field]: v ?? null }).catch(() => undefined); }} />;
}

/** A row of pictures with a name under each. What is in the story focus comes first. */
function Strip({ type, title, entries, limit, shape, sub, onMore }: {
  type: CollectionKey; title: string; entries: Entity[]; limit: number; shape: 'tall' | 'wide'; sub: (e: Entity) => string; onMore: () => void;
}) {
  const def = COLLECTION_BY_KEY[type];
  const types = useMemo(() => [type], [type]);
  const [all, setAll] = useState(false);
  const focus = useViewFocus();
  const sorted = useMemo(() => (focus.active ? [...entries].sort((a, b) => focus.rank(a.id) - focus.rank(b.id)) : entries), [entries, focus]);
  // Cut short only when that hides more than two pictures.
  const long = sorted.length > limit + 2;
  const shown = long && !all ? sorted.slice(0, limit) : sorted;
  const add = async () => {
    const e = await quickCreate(type);
    if (e) showOnPage(e);
  };
  return (
    <Section
      title={title} icon={def.icon} hue={def.hue} count={sorted.length} collapsible prefKey={`dash.${type}`}
      actions={(
        <>
          <Button size="sm" variant="ghost" onClick={onMore}>Open page</Button>
          <IconButton size="sm" icon="Plus" label={`New ${def.singular.toLowerCase()}`} onClick={() => { void add(); }} />
        </>
      )}
    >
      {sorted.length === 0
        ? <p className="meta">No {title.toLowerCase()} yet</p>
        : (
          <ul className={cx('dash-strip', `is-${shape}`)}>
            {shown.map((e) => (
              <li key={e.id} className={cx('dash-tile', focus.level(e.id) === 'out' && 'is-unfocused')}>
                <EntityArt id={e.id} shape={shape} fixed />
                <span className="dash-tile-name">
                  <button type="button" className="dash-tile-go" onClick={() => showOnPage(e)}>{asString(e.name) || e.id}</button>
                  <ReviewDot id={e.id} small />
                </span>
                {sub(e) && <span className="meta truncate">{sub(e)}</span>}
              </li>
            ))}
          </ul>
        )}
      {long && <Button size="sm" variant="ghost" className="dash-add" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${sorted.length}`}</Button>}
      <DeletedLine types={types} />
    </Section>
  );
}

const ROLE_FIELD = fieldOf('characters', 'role');
const KIND_FIELD = fieldOf('locations', 'kind');
const labelOf = (options: FieldOption[], value: unknown): string => options.find((o) => o.value === value)?.label ?? asString(value);

export function CastStrip() {
  const characters = useCollection('characters');
  const roles = useFieldOptions(ROLE_FIELD);
  const entries = useMemo(() => live(characters).sort((a, b) => rank(roles, a.role) - rank(roles, b.role)), [characters, roles]);
  return <Strip type="characters" title="Cast" entries={entries} limit={14} shape="tall" sub={(e) => labelOf(roles, e.role)} onMore={() => navigate('c', 'characters')} />;
}

/** Each place followed by the places inside it. A place whose parent is missing or circular stays at the top. */
function nestPlaces(places: Entity[]): Entity[] {
  const known = new Set(places.map((e) => e.id));
  const inside = new Map<string, Entity[]>();
  for (const e of places) {
    const parent = known.has(asString(e.parent)) ? asString(e.parent) : '';
    inside.set(parent, [...(inside.get(parent) ?? []), e]);
  }
  const out: Entity[] = [];
  const seen = new Set<string>();
  const walk = (e: Entity) => {
    if (seen.has(e.id)) return;
    seen.add(e.id);
    out.push(e);
    for (const child of inside.get(e.id) ?? []) walk(child);
  };
  for (const e of inside.get('') ?? []) walk(e);
  for (const e of places) walk(e);
  return out;
}

export function PlaceStrip() {
  const locations = useCollection('locations');
  const kinds = useFieldOptions(KIND_FIELD);
  const focus = useViewFocus();
  const entries = useMemo(() => nestPlaces(focusTree(live(locations), focus, (e) => asString(e.parent)).items), [locations, focus]);
  return <Strip type="locations" title="Places" entries={entries} limit={10} shape="wide" sub={(e) => labelOf(kinds, e.kind)} onMore={() => navigate('map')} />;
}
