// Light / dark theme, applied as data-theme on <html> and persisted as badger.theme.

import { useSyncExternalStore } from 'react';

export type Theme = 'light' | 'dark';

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('badger.theme', theme); } catch { /* not persisted */ }
  listeners.forEach((l) => l());
}

export const toggleTheme = (): void => setTheme(getTheme() === 'dark' ? 'light' : 'dark');

export const useTheme = (): Theme => useSyncExternalStore(subscribe, getTheme);
