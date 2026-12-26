// Full-screen image viewer.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { ImageRef } from '../../shared/types.ts';
import { mediaUrl } from '../lib/store.ts';
import { useEscape } from '../lib/overlay.ts';
import { IconButton } from './Button.tsx';
import { Icon } from './Icon.tsx';

/** Image viewer with captions; left/right arrows move, Escape or a click outside closes. */
export function Lightbox({ images, index, onClose }: { images: ImageRef[]; index: number; onClose: () => void }) {
  const [at, setAt] = useState(index);
  const ref = useRef<HTMLDivElement>(null);
  const n = images.length;
  useEscape(true, onClose);
  useEffect(() => {
    const before = document.activeElement;
    ref.current?.focus();
    return () => { if (before instanceof HTMLElement) before.focus({ preventScroll: true }); };
  }, []);
  const img = images[Math.min(at, n - 1)];
  if (!img) return null;
  const go = (d: number) => setAt((i) => (i + d + n) % n);
  return createPortal(
    <div
      ref={ref} className="ui-lightbox" role="dialog" aria-modal="true" aria-label={img.caption || 'Image'} tabIndex={-1}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); }}
      onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}
    >
      <img src={mediaUrl(img.src)} alt={img.caption ?? ''} />
      <div className="ui-lightbox-bar">
        {n > 1 && <IconButton icon="ChevronLeft" label="Previous image" onClick={() => go(-1)} />}
        <span className="grow ui-lightbox-caption">{img.caption || <span className="faint">No caption</span>}</span>
        {n > 1 && <span className="meta">{at + 1} / {n}</span>}
        <a className="ui-iconbtn is-ghost is-md" href={mediaUrl(img.src)} target="_blank" rel="noreferrer" aria-label="Open original" title="Open original">
          <Icon name="ExternalLink" size="lg" />
        </a>
        <IconButton icon="X" label="Close" onClick={onClose} />
        {n > 1 && <IconButton icon="ChevronRight" label="Next image" onClick={() => go(1)} />}
      </div>
    </div>,
    document.body,
  );
}

const useBox = create<{ images: ImageRef[]; index: number } | { images: null; index: 0 }>(() => ({ images: null, index: 0 }));

/** Open the viewer from anywhere: openLightbox(entity.images, 2). */
export function openLightbox(images: ImageRef[], index = 0): void {
  if (images.length) useBox.setState({ images, index }, true);
}

/** Rendered once by the app shell. */
export function LightboxHost() {
  const { images, index } = useBox();
  return images ? <Lightbox key={index} images={images} index={index} onClose={() => useBox.setState({ images: null, index: 0 }, true)} /> : null;
}
