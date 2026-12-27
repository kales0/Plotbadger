// What the busy badger says in its thought bubble: short lines, one at a time, each up long enough to read.
// Lines that come in faster than they can be read wait their turn, and when too many wait the oldest are left out,
// so the bubble never runs far behind what is happening.

import { useCallback, useEffect, useRef, useState } from 'react';

/** A line longer than this is cut at a word. */
export const THOUGHT_MAX = 90;
/** Lines that may wait behind the one on show. */
export const WAITING = 3;

/** One line of plain text, cut at a word when it is too long. */
export function trimThought(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= THOUGHT_MAX) return flat;
  const cut = flat.slice(0, THOUGHT_MAX);
  const at = cut.lastIndexOf(' ');
  return `${(at > THOUGHT_MAX * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.]+$/, '')}…`;
}

/** How long a line stays up, in milliseconds: longer for more words, within limits. */
export const showFor = (text: string): number => Math.min(6000, Math.max(2400, 1200 + text.length * 50));

/**
 * The waiting lines with one more. A line that repeats the one before it is left out. Over the limit, the oldest
 * waiting lines go: what is newest matters most.
 */
export function enqueue(waiting: string[], showing: string | null, text: string): string[] {
  const line = trimThought(text);
  if (!line || line === (waiting[waiting.length - 1] ?? showing)) return waiting;
  return [...waiting, line].slice(-WAITING);
}

export interface Thoughts {
  /** The line on show, or null while the bubble is away. */
  thought: string | null;
  think: (text: string) => void;
  clear: () => void;
}

export function useThoughts(): Thoughts {
  const [thought, setThought] = useState<string | null>(null);
  const waiting = useRef<string[]>([]);
  const showing = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const next = useCallback(() => {
    const line = waiting.current.shift() ?? null;
    showing.current = line;
    setThought(line);
    clearTimeout(timer.current);
    if (line) timer.current = setTimeout(next, showFor(line));
  }, []);

  const think = useCallback((text: string) => {
    waiting.current = enqueue(waiting.current, showing.current, text);
    if (!showing.current && waiting.current.length) next();
  }, [next]);

  const clear = useCallback(() => {
    clearTimeout(timer.current);
    waiting.current = [];
    showing.current = null;
    setThought(null);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);
  return { thought, think, clear };
}
