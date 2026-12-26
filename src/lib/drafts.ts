// Local editing state with autosave. Keeps what the user is typing separate from what the store says,
// so an agent's edit never erases a half-written sentence and a failed save never loses text.

import { useCallback, useEffect, useRef, useState } from 'react';
import { sameJson } from './util.ts';

export type SaveResult = void | Promise<unknown>;

export interface Draft<T> {
  value: T;
  /** Update the local value; it is saved after a pause, on flush, or on unmount. */
  set: (v: T) => void;
  /** Save now if there is anything unsaved (call on blur). */
  flush: () => void;
  /** Someone else changed this value while there was unsaved local text. Autosave waits for a decision. */
  conflict: boolean;
  /** The last save failed; the local text is kept. */
  failed: boolean;
  keepMine: () => void;
  takeTheirs: () => void;
}

/** How a stored value (first) can differ from the text that was typed (second) when it is still our own save. */
const sameLoosely = (a: unknown, b: unknown): boolean => {
  if (typeof a !== 'string' || typeof b !== 'string') return sameJson(a, b);
  const x = a.trim(), y = b.trim();
  // Blank text is not stored (the old value stays), and "1.0" is stored as 1.
  return x === y || !y || (x !== '' && Number(x) === Number(y));
};

const flushers = new Set<() => void>();

/** Save every unsaved draft on the page now (before a reload or project switch). */
export function flushDrafts(): void {
  flushers.forEach((f) => f());
}

window.addEventListener('pagehide', flushDrafts);

export function useDraft<T>(value: T, onSave: (v: T) => SaveResult, delay = 500): Draft<T> {
  const [draft, setDraft] = useState(value);
  const [conflict, setConflict] = useState(false);
  const [failed, setFailed] = useState(false);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  const valueRef = useRef(value);
  valueRef.current = value;
  const alive = useRef(true);
  const s = useRef({
    draft: value,
    seen: value,
    sent: undefined as { v: T } | undefined,
    dirty: false,
    conflict: false,
    inflight: 0,
    /** The user has left the control, so the stored version may replace the text. */
    idle: true,
    timer: undefined as ReturnType<typeof setTimeout> | undefined,
  }).current;

  const adopt = useCallback((v: T) => {
    s.draft = v;
    s.dirty = false;
    s.conflict = false;
    clearTimeout(s.timer);
    if (!alive.current) return;
    setDraft(v);
    setConflict(false);
    setFailed(false);
  }, [s]);

  const save = useCallback(() => {
    clearTimeout(s.timer);
    if (!s.dirty) return;
    s.dirty = false;
    s.conflict = false;
    const sent = { v: s.draft };
    s.sent = sent;
    s.inflight++;
    if (alive.current) { setConflict(false); setFailed(false); }
    Promise.resolve(saveRef.current(sent.v)).then(
      () => {
        s.inflight--;
        // What got stored can differ from what was typed (trimmed, or refused because blank). Do not
        // pull the text from under someone who is still in the field; flush() catches up on blur.
        if (s.idle && !s.dirty && s.inflight === 0 && !sameJson(valueRef.current, s.draft)) adopt(valueRef.current);
      },
      () => {
        s.inflight--;
        if (s.sent === sent) s.dirty = true;
        if (alive.current) setFailed(true);
      },
    );
  }, [s, adopt]);

  const flush = useCallback(() => {
    s.idle = true;
    if (s.dirty) { if (!s.conflict) save(); }
    // A conflict stays on screen until it is answered, also after the field is left.
    else if (!s.conflict && s.inflight === 0 && !sameJson(valueRef.current, s.draft)) adopt(valueRef.current);
  }, [s, save, adopt]);

  const set = useCallback((v: T) => {
    s.draft = v;
    s.dirty = true;
    s.idle = false;
    setDraft(v);
    clearTimeout(s.timer);
    if (!s.conflict) s.timer = setTimeout(save, delay);
  }, [s, save, delay]);

  useEffect(() => {
    if (sameJson(value, s.seen)) return;
    s.seen = value;
    if (s.inflight > 0) return; // our own save is on its way; reconciled when it settles
    if (sameJson(value, s.draft)) adopt(value);
    else if (!s.dirty && s.idle) adopt(value);
    // Still in the field with everything saved: what was stored may be a tidied copy of the text (trimmed).
    // That is our own save coming back, so the text stays as typed.
    else if (!s.dirty && sameLoosely(value, s.draft)) return;
    // Otherwise someone else changed it. The text is never swapped under the cursor: ask instead.
    else if (!s.dirty || !s.sent || !sameJson(value, s.sent.v)) {
      s.conflict = true;
      clearTimeout(s.timer);
      setConflict(true);
    }
  }, [value, s, adopt]);

  useEffect(() => {
    alive.current = true;
    flushers.add(save);
    return () => {
      alive.current = false;
      flushers.delete(save);
      save();
    };
  }, [save]);

  return {
    value: draft,
    set,
    flush,
    conflict,
    failed,
    // After a pause everything typed is already saved, so there is nothing "dirty" to send: send it again.
    keepMine: useCallback(() => { s.dirty = true; save(); }, [s, save]),
    takeTheirs: useCallback(() => adopt(valueRef.current), [adopt]),
  };
}

export interface Rows<T> {
  rows: T[];
  /** Stable React keys, one per row, that survive reordering. */
  keys: string[];
  /** Current index of a key, -1 once the row is gone. Use it in callbacks that may fire late (autosave). */
  at: (key: string) => number;
  set: (rows: T[]) => SaveResult;
  update: (index: number, next: T | ((row: T) => T)) => SaveResult;
  insert: (index: number, row: T) => SaveResult;
  remove: (index: number) => SaveResult;
  move: (from: number, to: number) => SaveResult;
}

let keySeq = 0;
const newKey = () => `r${++keySeq}`;

/**
 * Editing helpers for an array value. Every operation works on the latest rows, so two fields of the
 * same row can save in the same tick without overwriting each other.
 */
export function useRows<T>(value: T[], onChange: (rows: T[]) => SaveResult): Rows<T> {
  const latest = useRef(value);
  const seen = useRef(value);
  if (seen.current !== value) { seen.current = value; latest.current = value; }
  const keys = useRef<string[]>([]);
  while (keys.current.length < value.length) keys.current.push(newKey());
  if (keys.current.length > value.length && latest.current === value) keys.current.length = value.length;
  const change = useRef(onChange);
  change.current = onChange;

  const commit = (rows: T[]): SaveResult => {
    latest.current = rows;
    return change.current(rows);
  };
  return {
    rows: value,
    keys: keys.current,
    at: (key) => keys.current.indexOf(key),
    set: commit,
    update: (i, next) => {
      const rows = latest.current.slice();
      if (i < 0 || i >= rows.length) return;
      rows[i] = typeof next === 'function' ? (next as (row: T) => T)(rows[i]) : next;
      return commit(rows);
    },
    insert: (i, row) => {
      keys.current.splice(i, 0, newKey());
      return commit([...latest.current.slice(0, i), row, ...latest.current.slice(i)]);
    },
    remove: (i) => {
      keys.current.splice(i, 1);
      return commit(latest.current.filter((_, n) => n !== i));
    },
    move: (from, to) => {
      const rows = latest.current.slice();
      if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return;
      rows.splice(to, 0, ...rows.splice(from, 1));
      keys.current.splice(to, 0, ...keys.current.splice(from, 1));
      return commit(rows);
    },
  };
}
