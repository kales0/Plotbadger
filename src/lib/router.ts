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

/** The address on show. The browser's own is ahead of it only while a guard (below) is asking. */
let shown = location.hash;
// Parsed route is cached per hash so useRoute() returns a stable object.
let cachedHash = shown;
let cached = parse(cachedHash);
const listeners = new Set<() => void>();

/** The current route, outside React. */
export function getRoute(): Route {
  if (shown !== cachedHash) {
    cachedHash = shown;
    cached = parse(cachedHash);
  }
  return cached;
}

const notify = () => listeners.forEach((l) => l());

// ───────────────────────── leaving a page with something unsaved ─────────────────────────

/** Asks whether the page may be left. Resolves false to stay. */
export type LeaveGuard = () => Promise<boolean>;

let guard: LeaveGuard | undefined;
let asking = false;
/** The next change of address has been agreed to. */
let passing = false;

const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();   // the browser asks in its own words

/**
 * While set, going to another page or project waits for the answer of `ask`, however it was started: a link, the back
 * button, the address bar or a call. Changing only the query (`?sel=`) is not leaving. Closing or reloading the tab
 * makes the browser ask. Returns the function that takes the guard away. One guard at a time: the page on show.
 */
export function guardLeaving(ask: LeaveGuard): () => void {
  guard = ask;
  window.addEventListener('beforeunload', onUnload);
  return () => {
    if (guard !== ask) return;
    guard = undefined;
    window.removeEventListener('beforeunload', onUnload);
  };
}

function mustAsk(next: Route): boolean {
  const cur = getRoute();
  return !!guard && (next.slug !== cur.slug || next.view !== cur.view || next.arg !== cur.arg);
}

function askToLeave(answer: (leave: boolean) => void): void {
  if (asking || !guard) return;
  asking = true;
  void guard().catch(() => false).then((leave) => { asking = false; answer(leave); });
}

// Every entry in the tab's history gets a number, so that a step the browser has already taken can be taken back.
const stepOf = (): number | undefined => {
  const step = (history.state as { step?: unknown } | null)?.step;
  return typeof step === 'number' ? step : undefined;
};
/** The number of the entry on show. */
let at = 0;
// The self-tests load this file without a browser.
if (typeof history !== 'undefined') {
  at = stepOf() ?? 0;
  history.replaceState({ step: at }, '');
}

/** The address has changed: a link, back or forward, or typed by hand. */
function onAddress(): void {
  const hash = location.hash;
  if (hash === shown) { at = stepOf() ?? at; return; }
  const step = stepOf() ?? at + 1;             // no number yet: a new entry after this one
  if (stepOf() === undefined) history.replaceState({ step }, '');
  if (asking) return;                          // settled by the answer
  if (passing || !mustAsk(parse(hash))) {
    passing = false;
    shown = hash;
    at = step;
    notify();
    return;
  }
  const travel = (to: number) => { const by = to - (stepOf() ?? to); if (by) history.go(by); return by !== 0; };
  askToLeave((leave) => {
    if (!leave) { travel(at); return; }
    passing = true;
    if (!travel(step)) onAddress();
  });
  travel(at);
}

window.addEventListener('hashchange', onAddress);
window.addEventListener('popstate', onAddress);

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

function go(next: Route, replace: boolean): void {
  const hash = format(next);
  if (hash === shown) return;
  const move = () => {
    if (replace) history.replaceState({ step: at }, '', hash);
    else history.pushState({ step: ++at }, '', hash);
    shown = location.hash;
    notify();
  };
  if (mustAsk(next)) askToLeave((leave) => { if (leave) move(); });
  else move();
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
