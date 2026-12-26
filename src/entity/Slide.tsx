// Opens and closes content by sliding its height. Content is only in the page while open.

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { cx } from '../lib/util.ts';

const CLOSE_MS = 200; // keep in step with .slide in styles/entity.css

/** Height transition for expanding in place. Nothing moves on first render, only when `open` changes. */
export function Slide({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  const [was, setWas] = useState(open);
  const [phase, setPhase] = useState<'still' | 'opening' | 'closing'>('still');
  if (was !== open) {
    setWas(open);
    setPhase(open ? 'opening' : 'closing');
  }
  useEffect(() => {
    if (phase === 'still') return;
    const t = setTimeout(() => setPhase('still'), CLOSE_MS);
    return () => clearTimeout(t);
  }, [phase]);
  if (!open && phase !== 'closing') return null;
  return (
    <div className={cx('slide', phase !== 'still' && `is-${phase}`, className)} inert={!open || undefined}>
      <div className="slide-inner">{children}</div>
    </div>
  );
}
