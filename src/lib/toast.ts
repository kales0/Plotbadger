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
  /** Milliseconds before it leaves; 0 keeps it until dismissed. Default 4000 (errors 8000). */
  duration?: number;
  /** Toasts with the same key replace each other instead of stacking. */
  key?: string;
}

export interface ToastItem extends ToastOptions { id: number; message: string; at: number }

export const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));

let nextId = 1;
const MAX_VISIBLE = 5;

/** Show a short message. Returns an id usable with dismissToast. */
export function toast(message: string, opts: ToastOptions = {}): number {
  const id = nextId++;
  const item: ToastItem = { ...opts, id, message, at: Date.now() };
  useToasts.setState((s) => {
    const rest = opts.key ? s.items.filter((t) => t.key !== opts.key) : s.items;
    return { items: [...rest, item].slice(-MAX_VISIBLE) };
  });
  return id;
}

export function dismissToast(id: number): void {
  useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) }));
}
