// Hash router. URL shape: #/<slug>/<view>[/<arg>]?sel=<entity id>&k=v

import { useSyncExternalStore } from 'react';

export interface Route { slug: string; view: string; arg?: string; sel?: string; query: Record<string, string> }

const decode = (s: string): string => { try { return decodeURIComponent(s); } catch { return s; } };

function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const q = raw.indexOf('?');
  const path = q < 0 ? raw : raw.slice(0, q);
  const [slug = '', view = '', ...rest] = path.split('/').filter(Boolean).map(decode);
  const query: Record<string, string> = {};
  let sel: string | undefined;
  if (q >= 0) for (const [k, v] of new URLSearchParams(raw.slice(q + 1))) {
    if (k === 'sel') sel = v || undefined;
    else query[k] = v;
  }
  return { slug, view: view || 'dashboard', arg: rest.length ? rest.join('/') : undefined, sel, query };
}

function format(r: Route): string {
  const path = [r.slug, ...r.view.split('/'), ...(r.arg ? r.arg.split('/') : [])].map(encodeURIComponent).join('/');
  const params = new URLSearchParams(r.query);
  if (r.sel) params.set('sel', r.sel);
  const qs = params.toString();
  return `#/${path}${qs ? `?${qs}` : ''}`;
}

// Parsed route is cached per hash so useRoute() returns a stable object.
let cachedHash = location.hash;
let cached = parse(cachedHash);
const listeners = new Set<() => void>();

/** The current route, outside React. */
export function getRoute(): Route {
  if (location.hash !== cachedHash) {
    cachedHash = location.hash;
    cached = parse(cachedHash);
  }
  return cached;
}

const notify = () => listeners.forEach((l) => l());
window.addEventListener('hashchange', notify);
window.addEventListener('popstate', notify);

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

function go(next: Route, replace: boolean): void {
  const hash = format(next);
  if (hash === location.hash) return;
  if (replace) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
  notify();
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, getRoute);
}

/** Is this entity the one open in the drawer? Cheaper than useRoute() in long lists. */
export function useIsSelected(id: string): boolean {
  return useSyncExternalStore(subscribe, () => getRoute().sel === id);
}

/** Go to a view. Drops the previous query and closes the drawer unless `query.sel` is given. */
export function navigate(view: string, arg?: string, query?: Record<string, string>): void {
  const { sel, ...rest } = query ?? {};
  go({ slug: getRoute().slug, view, arg, sel, query: rest }, false);
}

/** Merge into the current query (null removes a key). Does not add a browser-history step. */
export function setQuery(patch: Record<string, string | null>): void {
  const cur = getRoute();
  const query = { ...cur.query };
  let sel = cur.sel;
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'sel') sel = v ?? undefined;
    else if (v === null) delete query[k];
    else query[k] = v;
  }
  go({ ...cur, query, sel }, true);
}

/** Open an entity in the detail drawer over the current view. */
export function openEntity(id: string): void {
  go({ ...getRoute(), sel: id }, false);
}

export function closeEntity(): void {
  const cur = getRoute();
  if (cur.sel) go({ ...cur, sel: undefined }, false);
}

/** Point the URL at another project (used by the store; views call switchProject). */
export function goToProject(slug: string, view = 'dashboard', replace = false): void {
  go({ slug, view, query: {} }, replace);
}

/** Link address of a view in the current project, for <a href>. */
export function hrefFor(view: string, arg?: string): string {
  return format({ slug: getRoute().slug, view, arg, query: {} });
}
