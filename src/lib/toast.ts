// Toast state. Rendered by shell/Toasts.tsx; call toast() from anywhere.

import { create } from 'zustand';
import type { Hue } from '../../shared/types.ts';

export type ToastTone = 'info' | 'ok' | 'error' | 'agent';

export interface ToastOptions {
  tone?: ToastTone;
  /** Lucide icon name (defaults to one matching the tone). */
  icon?: string;
  hue?: Hue;
  detail?: string;
  action?: { label: string; run: () => void };
  /** Milliseconds before it leaves; 0 keeps it until dismissed. Default 4000 (errors 8000), and at least 10000 with an action. */
  duration?: number;
  /** Toasts with the same key replace each other instead of stacking. */
  key?: string;
}

export interface ToastItem extends ToastOptions {
  id: number;
  message: string;
  at: number;
  /** Its place in the stack, which it keeps for as long as it is there. */
  slot: number;
  /** It has left. Its place is held until the toasts above it have left too, so that none of them moves under a click. */
  gone?: boolean;
}

/** In stack order: the first is at the bottom, a new one goes on top. */
export const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));

let nextId = 1;
const MAX_VISIBLE = 5;
/** Places in the stack, held ones included. Only a long unbroken run of toasts gets this far. */
const MAX_SLOTS = 8;

/** A held place with nothing left above it is not needed any more. */
function settle(items: ToastItem[]): ToastItem[] {
  let end = items.length;
  while (end > 0 && items[end - 1].gone) end--;
  return items.slice(0, end);
}

/** Show a short message. Returns an id usable with dismissToast. */
export function toast(message: string, opts: ToastOptions = {}): number {
  const id = nextId++;
  const item: ToastItem = { ...opts, id, message, at: Date.now(), slot: id };
  useToasts.setState((s) => {
    // The same key takes over the toast where it stands.
    const at = opts.key ? s.items.findIndex((t) => !t.gone && t.key === opts.key) : -1;
    if (at >= 0) return { items: s.items.map((t, i) => (i === at ? { ...item, slot: t.slot } : t)) };
    const items = [...s.items, item];
    // Too many at once: the oldest leaves and its place stays.
    const shown = items.filter((t) => !t.gone);
    const oldest = shown.length > MAX_VISIBLE ? shown[0] : undefined;
    return { items: items.map((t) => (t === oldest ? { ...t, gone: true } : t)).slice(-MAX_SLOTS) };
  });
  return id;
}

export function dismissToast(id: number): void {
  useToasts.setState((s) => ({ items: settle(s.items.map((t) => (t.id === id ? { ...t, gone: true } : t))) }));
}
