// UI scale. Ctrl+= / Ctrl++ / Ctrl+- / Ctrl+0 and Ctrl+wheel change --ui-scale instead of browser zoom.

import { useSyncExternalStore } from 'react';
import { clamp } from './util.ts';

export const SCALE_MIN = 0.8;
export const SCALE_MAX = 1.8;
export const SCALE_STEP = 0.1;

const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const tidy = (n: number) => Math.round(clamp(n, SCALE_MIN, SCALE_MAX) * 100) / 100;

function readSaved(): number {
  try { return tidy(parseFloat(localStorage.getItem('badger.scale') ?? '1') || 1); } catch { return 1; }
}

let current = readSaved();

export const getScale = (): number => current;

export function setScale(n: number): void {
  current = tidy(n);
  document.documentElement.style.setProperty('--ui-scale', String(current));
  try { localStorage.setItem('badger.scale', String(current)); } catch { /* not persisted */ }
  listeners.forEach((l) => l());
}

export const stepScale = (dir: 1 | -1): void => setScale(current + dir * SCALE_STEP);
export const resetScale = (): void => setScale(1);
export const useScale = (): number => useSyncExternalStore(subscribe, getScale);

/** Install the keyboard and wheel handlers once at startup. */
export function installScaleControls(): void {
  setScale(current);
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (e.key === '=' || e.key === '+') stepScale(1);
    else if (e.key === '-' || e.key === '_') stepScale(-1);
    else if (e.key === '0') resetScale();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true });

  let travel = 0;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener('wheel', (e) => {
    if (!e.ctrlKey) return;
    // A view that zooms its own canvas on Ctrl+wheel can opt out with data-own-zoom.
    if (e.target instanceof Element && e.target.closest('[data-own-zoom]')) return;
    e.preventDefault();
    e.stopPropagation();
    // deltaMode 1 counts lines, not pixels. Trackpads send many small deltas, so add them up.
    travel += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    if (Math.abs(travel) >= 60) {
      stepScale(travel < 0 ? 1 : -1);
      travel = 0;
    }
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => { travel = 0; }, 250);
  }, { passive: false, capture: true });
}
