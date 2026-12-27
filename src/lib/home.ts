// Where an entry lives: the page that shows it among the entries around it, and how to open it there.

import type { Entity } from '../../shared/types.ts';
import { navigate } from './router.ts';
import { isVisible, useBadger } from './store.ts';

/**
 * The page an entry lives on. `view` is the page's path as the address has it, so it can go straight into
 * `navigate` or `hrefFor`; `query` is what makes that page open this entry.
 */
export function homeOf(entity: Entity): { view: string; query?: Record<string, string> } {
  const { id, type } = entity;
  const list = { view: `c/${type}`, query: { open: id } };
  // The Beats page and the Map leave out what is cut and what belongs to another branch only. The list has those too.
  const shown = entity.status !== 'cut' && isVisible(entity);
  switch (type) {
    case 'beats': return shown ? { view: 'walkthrough', query: { beat: id } } : list;
    case 'locations': return shown ? { view: 'map', query: { place: id } } : list;
    // The Dialogue trees page takes its conversation from the path: #/<slug>/dialogue/<id>.
    case 'dialogues': return { view: `dialogue/${id}` };
    default: return list;
  }
}

/** Go to the entry on its own page, in the current project. */
export function showOnPage(entity: Entity): void {
  const { view, query } = homeOf(entity);
  // The router holds a page's name and its argument apart, and compares both to tell whether a page is being left.
  const [page, ...rest] = view.split('/');
  navigate(page, rest.join('/') || undefined, query);
}

/** The same by id: what an ordinary click on an entry's name does where the page cannot open it in place. */
export function showEntry(id: string): void {
  const entity = useBadger.getState().entities[id];
  if (entity) showOnPage(entity);
}
