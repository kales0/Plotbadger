// One Escape handler for the whole app: only the top-most open overlay reacts.

import { useEffect, useRef } from 'react';
import { holdOverlay } from './router.ts';

const stack: { close: () => void }[] = [];

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || stack.length === 0) return;
  e.preventDefault();
  stack[stack.length - 1].close();
});

/** Register an overlay while `open`. Escape calls `close` on the most recently opened one. */
export function useEscape(open: boolean, close: () => void): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => {
    if (!open) return;
    const entry = { close: () => ref.current() };
    stack.push(entry);
    return () => { stack.splice(stack.indexOf(entry), 1); };
  }, [open]);
}

/**
 * While mounted, the browser's Back button calls `close` instead of leaving the page: what is open over the page is
 * one step in the history. Use it in the part that is on show for as long as the thing is open.
 */
export function useBackCloses(close: () => void): void {
  const ref = useRef(close);
  ref.current = close;
  useEffect(() => holdOverlay(() => ref.current()), []);
}
