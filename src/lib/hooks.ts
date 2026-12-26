import { useEffect, useRef, useState } from 'react';

/** Current time, refreshed every `everyMs`; keeps "5m ago" labels honest. */
export function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}

/** Global shortcut, e.g. useHotkey('k', openPalette) for Ctrl+K / Cmd+K. */
export function useHotkey(key: string, run: () => void): void {
  const ref = useRef(run);
  ref.current = run;
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === key) {
        e.preventDefault();
        ref.current();
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [key]);
}
