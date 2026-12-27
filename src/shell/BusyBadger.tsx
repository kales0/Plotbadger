// The busy badger on a canvas. It moves while it is on the page, holds still for reduced motion, and stops
// while the tab is hidden. Each of its pixels is painted as a square of SCALE by SCALE, so the canvas can be shown
// at any size near that and keep clean edges.

import { useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme.ts';
import { cx } from '../lib/util.ts';
import { ART_FRAME_MS, ART_FRAMES, ART_H, ART_W, paint } from './busyBadgerArt.ts';

/** Canvas pixels to each pixel of the drawing. */
const SCALE = 4;

export function BusyBadger({ className }: { className?: string }) {
  const dark = useTheme() === 'dark';
  const ref = useRef<HTMLCanvasElement>(null);
  /** Where the loop is, kept across a change of theme. */
  const at = useRef(0);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    // The drawing is painted at its own size out of sight, then copied over enlarged, pixel for pixel.
    const small = document.createElement('canvas');
    small.width = ART_W;
    small.height = ART_H;
    const art = small.getContext('2d');
    if (!ctx || !art) return undefined;
    const image = art.createImageData(ART_W, ART_H);
    const draw = () => {
      paint(art, image, at.current, dark);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, ART_W * SCALE, ART_H * SCALE);
      ctx.drawImage(small, 0, 0, ART_W * SCALE, ART_H * SCALE);
    };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    const run = () => {
      clearInterval(timer);
      if (document.hidden) return;
      draw();
      if (calm.matches) return;
      timer = setInterval(() => {
        at.current = (at.current + 1) % ART_FRAMES;
        draw();
      }, ART_FRAME_MS);
    };
    calm.addEventListener('change', run);
    document.addEventListener('visibilitychange', run);
    run();
    return () => {
      clearInterval(timer);
      calm.removeEventListener('change', run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [dark]);
  return <canvas ref={ref} width={ART_W * SCALE} height={ART_H * SCALE} className={cx('busy-badger', className)} aria-hidden="true" />;
}
