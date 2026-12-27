// The busy badger on a canvas. Awake, it writes in its journal; asleep, it lies down on it and breathes. It holds
// still for reduced motion and stops while the tab is hidden. Each of its pixels is painted as a square of SCALE by
// SCALE, so the canvas can be shown at any size near that and keep clean edges.

import { useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme.ts';
import { cx } from '../lib/util.ts';
import { ART_ASLEEP, ART_FRAME_MS, ART_FRAMES, ART_H, ART_SLEEP_FRAMES, ART_W, paint } from './busyBadgerArt.ts';

/** Canvas pixels to each pixel of the drawing. */
const SCALE = 4;

export function BusyBadger({ asleep = false, className }: { asleep?: boolean; className?: string }) {
  const dark = useTheme() === 'dark';
  const ref = useRef<HTMLCanvasElement>(null);
  /** Where the animation is, kept across a change of theme: the place in the writing loop, how far down to sleep, the sleeper's breathing. */
  const at = useRef({ index: 0, depth: asleep ? ART_ASLEEP : 0, clock: 0 });
  const sleeping = useRef(asleep);
  sleeping.current = asleep;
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
      const { index, depth, clock } = at.current;
      paint(art, image, index, dark, depth, clock);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, ART_W * SCALE, ART_H * SCALE);
      ctx.drawImage(small, 0, 0, ART_W * SCALE, ART_H * SCALE);
    };
    // Going to sleep takes a step at a time, waking two; either can turn round half way.
    const tick = () => {
      const a = at.current;
      if (sleeping.current) {
        if (a.depth < ART_ASLEEP) a.depth++;
        else a.clock = (a.clock + 1) % ART_SLEEP_FRAMES;
      } else if (a.depth > 0) {
        a.depth = Math.max(0, a.depth - 2);
        if (!a.depth) a.clock = 0;
      } else a.index = (a.index + 1) % ART_FRAMES;
      draw();
    };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    const run = () => {
      clearInterval(timer);
      if (document.hidden) return;
      if (calm.matches) { at.current.depth = sleeping.current ? ART_ASLEEP : 0; draw(); return; }
      draw();
      timer = setInterval(tick, ART_FRAME_MS);
    };
    calm.addEventListener('change', run);
    document.addEventListener('visibilitychange', run);
    run();
    return () => {
      clearInterval(timer);
      calm.removeEventListener('change', run);
      document.removeEventListener('visibilitychange', run);
    };
    // With reduced motion nothing ticks, so a change between asleep and awake is drawn by running this again.
  }, [dark, asleep]);
  return <canvas ref={ref} width={ART_W * SCALE} height={ART_H * SCALE} className={cx('busy-badger', className)} aria-hidden="true" />;
}
