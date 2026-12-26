import { useRef } from 'react';

/**
 * Hands back last render's object for every item that has not changed. React Flow and memoised cards
 * compare by identity, so one edited beat does not redraw the whole canvas. Items must be plain data.
 */
export function useStable<T extends { id: string }>(items: T[]): T[] {
  const cache = useRef(new Map<string, { item: T; json: string }>());
  const next = new Map<string, { item: T; json: string }>();
  const out = items.map((item) => {
    const json = JSON.stringify(item);
    const old = cache.current.get(item.id);
    const entry = old?.json === json ? old : { item, json };
    next.set(item.id, entry);
    return entry.item;
  });
  cache.current = next;
  return out;
}
