// The small picture of an entry among the entries it is connected to. The side panel and the sheet both show it.

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { inBranch } from '../../shared/graph.ts';
import { useBadger, useIndex } from '../lib/store.ts';
import { ErrorBoundary } from '../ui/Feedback.tsx';
import { usePick } from './inPlace.ts';

// This lives with its view and pulls in code an entry does not need up front.
const MiniGraph = lazy(() => import('../views/graph/MiniGraph.tsx').then((m) => ({ default: m.MiniGraph })));

/** Enough neighbours to show a shape, and few enough to read. */
const FEWEST = 2;
const MOST = 12;

/** Whether the picture is worth drawing for this entry in the branch on show. */
function useHasPicture(id: string): boolean {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  return useMemo(() => {
    const near = new Set([...(index.out.get(id) ?? []).map((x) => x.to), ...(index.in.get(id) ?? []).map((x) => x.from)]);
    near.delete(id);
    const count = [...near].filter((x) => { const other = index.byId.get(x); return other && inBranch(other, branch, index); }).length;
    return count >= FEWEST && count <= MOST;
  }, [id, index, branch]);
}

/** Holds the place of its content and puts it on the page only while that place is on screen or close to it. */
function WhileSeen({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  // The height the content had when it was last there, so the page does not jump as it comes and goes.
  const [room, setRoom] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const watcher = new IntersectionObserver((entries) => {
      const on = entries[entries.length - 1].isIntersecting;
      if (!on) setRoom(el.offsetHeight);
      setSeen(on);
    }, { rootMargin: '300px' });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  return <div ref={box} className="ent-near" style={seen || !room ? undefined : { minHeight: room }}>{seen && children}</div>;
}

export interface NeighbourhoodProps {
  id: string;
  /** Draw it only while it is on screen: for pages that keep many entries open at once. */
  whenSeen?: boolean;
}

/**
 * The picture of connections, for entries with enough of them to show a shape and few enough to read.
 * It is an extra that must never take its host down with it, and it shows nothing while loading.
 */
export function Neighbourhood({ id, whenSeen }: NeighbourhoodProps) {
  const has = useHasPicture(id);
  const pick = usePick();
  if (!has) return null;
  const picture = <ErrorBoundary label="The picture of connections" resetKey={id}><Suspense fallback={null}><MiniGraph id={id} roomy onPick={pick ?? undefined} /></Suspense></ErrorBoundary>;
  return whenSeen ? <WhileSeen>{picture}</WhileSeen> : picture;
}
