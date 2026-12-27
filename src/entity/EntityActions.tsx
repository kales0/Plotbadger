// The "⋯" menu of an entry: everything that can be done with it as a whole. The panel, the rows and the sheet all show this one.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { CollectionKey, Entity } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { homeOf, showOnPage } from '../lib/home.ts';
import { getRoute, openEntity } from '../lib/router.ts';
import { createEntity, deleteEntity, useBadger } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { asString, copyText, cx } from '../lib/util.ts';
import { IconButton } from '../ui/Button.tsx';
import { confirm } from '../ui/Modal.tsx';
import { Menu, Popover } from '../ui/Popover.tsx';
import type { MenuItem } from '../ui/Popover.tsx';
import { EntityPickerPanel } from './EntityPicker.tsx';
import { mergeDialog } from './merge.tsx';

/** Absolute path of an entity's file, in the style of the machine it lives on. */
export function entityFilePath(e: Pick<Entity, 'id' | 'type'>): string {
  const dir = useBadger.getState().projectDir.replace(/[\\/]+$/, '');
  const sep = dir.includes('\\') ? '\\' : '/';
  return [dir, e.type, `${e.id}.json`].join(sep);
}

/** A line that tells an agent exactly which entry is meant. */
export function agentReference(e: Entity): string {
  return `${COLLECTION_BY_KEY[e.type]?.singular ?? e.type} "${asString(e.name)}" (id: ${e.id}, file: ${entityFilePath(e)})`;
}

export async function copyWithToast(text: string, what: string): Promise<void> {
  const ok = await copyText(text);
  toast(ok ? `Copied ${what}` : 'Could not reach the clipboard', { tone: ok ? 'ok' : 'error', detail: ok && text.length < 120 ? text : undefined, key: 'copy' });
}

async function copyForAi(id: string) {
  try {
    const { exportEntryToClipboard } = await import('../views/export/quickExport.ts');
    await exportEntryToClipboard(id);
  } catch {
    toast('Could not copy this entry', { tone: 'error', key: 'copy' });
  }
}

/** In the panel the copy takes the place of the original; anywhere else the page stays as it is. */
async function duplicate(e: Entity, inPanel?: boolean) {
  const { id: _id, createdAt: _ca, createdBy: _cb, updatedAt: _ua, updatedBy: _ub, notes: _n, pos: _p, ...rest } = e;
  const made = await createEntity(e.type, { ...rest, name: `${asString(e.name)} (copy)` }).catch(() => null);
  if (!made) return;
  if (inPanel) openEntity(made.id);
  else toast(`Created "${asString(made.name)}"`, { tone: 'ok', action: { label: 'Open in panel', run: () => openEntity(made.id) } });
}

async function remove(e: Entity) {
  const used = useBadger.getState().index.in.get(e.id)?.length ?? 0;
  const yes = await confirm({
    title: `Delete "${asString(e.name) || e.id}"?`,
    message: `The file is moved to the project's trash folder.${used ? ` ${used} connection${used === 1 ? '' : 's'} from other entries will be left pointing at nothing.` : ''} To keep it for reference instead, set its status to Cut.`,
    confirmLabel: 'Delete', danger: true,
  });
  if (yes) await deleteEntity(e.id).catch(() => undefined);
}

/** The page on show is the entry's own and has it open, so going there would change nothing. */
function isOnItsPage(e: Entity): boolean {
  const { view, query } = homeOf(e);
  const route = getRoute();
  const page = route.arg ? `${route.view}/${route.arg}` : route.view;
  return page === view && Object.entries(query ?? {}).every(([key, value]) => route.query[key] === value);
}

export interface EntityActionsProps {
  id: string;
  size?: 'sm' | 'md';
  className?: string;
  /** What the place it is shown in adds, above the actions every entry has. */
  before?: MenuItem[] | (() => MenuItem[]);
  /** Shown in the panel itself, so it does not offer to open it. */
  inPanel?: boolean;
}

/** The "⋯" button of an entry with its menu. Everything is looked up when the menu opens, so a long list of rows stays cheap. */
export function EntityActions({ id, size = 'sm', className, before, inPanel }: EntityActionsProps) {
  const button = useRef<HTMLButtonElement | null>(null);
  /** The collection to choose from while choosing what to merge with. */
  const [picking, setPicking] = useState<CollectionKey | null>(null);
  const closePicker = useCallback(() => setPicking(null), []);
  const itself = useMemo(() => [id], [id]);

  const items = (): MenuItem[] => {
    const { entities, index } = useBadger.getState();
    const e = entities[id];
    if (!e) return [];
    const extra = typeof before === 'function' ? before() : before ?? [];
    const places: MenuItem[] = [
      ...(isOnItsPage(e) ? [] : [{ label: 'Show on its page', icon: 'Target', onSelect: () => showOnPage(e) }]),
      ...(inPanel ? [] : [{ label: 'Open in panel', icon: 'PanelRight', onSelect: () => openEntity(id) }]),
    ];
    return [
      ...extra,
      ...(extra.length ? ['divider' as const] : []),
      ...places,
      ...(places.length ? ['divider' as const] : []),
      { label: 'Copy for AI', icon: 'Copy', onSelect: () => { void copyForAi(id); } },
      { label: 'Copy agent prompt reference', icon: 'Bot', onSelect: () => { void copyWithToast(agentReference(e), 'reference'); } },
      { label: 'Copy id', icon: 'Hash', onSelect: () => { void copyWithToast(id, 'id'); } },
      { label: 'Copy file path', icon: 'FileText', onSelect: () => { void copyWithToast(entityFilePath(e), 'file path'); } },
      'divider',
      { label: 'Duplicate', icon: 'CopyPlus', onSelect: () => { void duplicate(e, inPanel); } },
      { label: 'Merge with…', icon: 'GitMerge', disabled: (index.byType[e.type]?.length ?? 0) < 2, onSelect: () => setPicking(e.type) },
      { label: `Delete ${COLLECTION_BY_KEY[e.type]?.singular.toLowerCase() ?? 'entry'}`, icon: 'Trash2', danger: true, onSelect: () => { void remove(e); } },
    ];
  };

  return (
    <>
      <Menu
        label="Entry actions" placement="bottom-end" width="16rem" items={items}
        trigger={(p) => (
          <IconButton
            icon="Ellipsis" size={size} label="More actions" className={cx('ent-dots', className)} {...p} aria-expanded={p['aria-expanded'] || !!picking}
            onClick={(ev) => { button.current = ev.currentTarget; setPicking(null); p.onClick(); }}
          />
        )}
      />
      {picking && (
        <Popover open onClose={closePicker} anchor={button.current} placement="bottom-end" width="22rem" label="Choose an entry">
          <EntityPickerPanel
            to={[picking]} value={[]} exclude={itself} allowCreate={false} placeholder={`Search ${COLLECTION_BY_KEY[picking]?.plural.toLowerCase() ?? 'entries'}`}
            onChange={([other]) => { if (other) void mergeDialog([id, other]); }} onClose={closePicker}
          />
        </Popover>
      )}
    </>
  );
}
