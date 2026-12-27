// Small pure helpers shared across the client.

export type ClassValue = string | false | null | undefined;

/** Join class names, skipping falsy ones. */
export function cx(...parts: ClassValue[]): string {
  return parts.filter(Boolean).join(' ');
}

export const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

/** Defensive readers: agents hand-write JSON, so any field may be missing or of the wrong type. */
export function asString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

/** Coerces to string[]. A bare string becomes a one-item list; nested junk is dropped. */
export function asStrings(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string' || typeof x === 'number').map(String);
  return typeof v === 'string' && v ? [v] : [];
}

/** Coerces to an array of plain objects (rows). */
export function asRows<T extends object = Record<string, unknown>>(v: unknown): T[] {
  return Array.isArray(v) ? (v.filter((x) => x !== null && typeof x === 'object' && !Array.isArray(x)) as T[]) : [];
}

export function asNumber(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** True for undefined, null, '', [], {} and lists of only-empty things. */
export function isEmpty(v: unknown): boolean {
  if (v === undefined || v === null || v === false) return true;
  if (typeof v === 'string') return v.trim() === '';
  if (Array.isArray(v)) return v.every(isEmpty);
  if (typeof v === 'object') return Object.values(v as object).every(isEmpty);
  return false;
}

export function sameJson(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export interface Debounced<A extends unknown[]> { (...args: A): void; flush(): void; cancel(): void }

export function debounce<A extends unknown[]>(fn: (...args: A) => void, ms: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last: A | undefined;
  const run = () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    const args = last;
    last = undefined;
    if (args) fn(...args);
  };
  const d = ((...args: A) => {
    last = args;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, ms);
  }) as Debounced<A>;
  d.flush = run;
  d.cancel = () => { if (timer) clearTimeout(timer); timer = undefined; last = undefined; };
  return d;
}

/** "just now", "5m ago", "3h ago", "yesterday", "12 Mar", "12 Mar 2025". */
export function timeAgo(iso: string | number | undefined, now = Date.now()): string {
  if (!iso) return '';
  const t = typeof iso === 'number' ? iso : Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.round((now - t) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 172800) return 'yesterday';
  if (s < 604800) return `${Math.round(s / 86400)}d ago`;
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

export function fullDate(iso: string | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

/** "user" -> "You", "agent:writer" -> "writer", "agent" -> "Agent". */
export function actorLabel(by: string | undefined): string {
  if (!by || by === 'user') return 'You';
  if (by === 'agent') return 'Agent';
  return by.startsWith('agent:') ? by.slice(6) || 'Agent' : by;
}

export const isAgent = (by: string | undefined): boolean => !!by && by !== 'user';

/** "a", "a and b", "a, b and c" */
export const listed = (parts: string[]): string => (parts.length < 3 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** 0 = no match; higher = better. Every whitespace-separated word of the query must match. */
export function matchScore(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const t = text.toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  let total = 0;
  const words = q.split(/\s+/);
  for (const w of words) {
    const at = t.indexOf(w);
    if (at === 0) total += 60;
    else if (at > 0) total += /[^a-z0-9]/.test(t[at - 1]) ? 45 : 25;
    else {
      const sub = subsequence(w, t);
      if (!sub) return 0;
      total += sub;
    }
  }
  return total / words.length;
}

/** Letters in order with small gaps ("chr" ~ "character"). Kept strict so noise does not match. */
function subsequence(w: string, t: string): number {
  if (w.length < 3) return 0;
  let first = -1;
  let at = -1;
  for (const ch of w) {
    at = t.indexOf(ch, at + 1);
    if (at < 0) return 0;
    if (first < 0) first = at;
  }
  const span = at - first + 1;
  return span <= w.length * 2.5 ? 10 : 0;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/** Current pixel size of 1rem (changes with the UI scale). */
export function remPx(): number {
  return parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
}

export const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));
