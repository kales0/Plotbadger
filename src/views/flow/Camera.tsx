// The camera and its buttons. A canvas opens where she left it, or else at the start of the story at a
// readable size. Where she left it is remembered per level, in rem so that it survives a change of UI
// scale. Lives inside the canvas.

import { useCallback, useEffect, useRef } from 'react';
import { ControlButton, Controls, getViewportForBounds, useOnViewportChange, useReactFlow, useStoreApi } from '@xyflow/react';
import type { Viewport } from '@xyflow/react';
import { getPref, setPref } from '../../lib/prefs.ts';
import { asNumber, clamp } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import type { BeatBox, FlowLayout, Stub } from './flowLayout.ts';

const HEADER = 3.75;      // rem above the bands for the act names, which keep their size on screen
const PAD = 2;            // rem around the start of the story
const BELOW = 3.5;        // rem kept clear for the buttons at the bottom
const ADD_ACT = 8.5;      // rem after the last band for "Add act"
/** Low enough for "Fit" to frame a long story. */
export const MIN_ZOOM = 0.05;
const MIN_FIRST_ZOOM = 0.85;
/** Long enough for the cards to be measured. */
const SETTLE_MS = 130;
const MOVE_MS = 250;

interface CameraProps {
  level: string;
  layout: FlowLayout;
  boxes: BeatBox[];
  stubs: Stub[];
  /** Act bands are drawn. */
  banded: boolean;
  rem: number;
  /** Changes when the canvas has been tidied up. */
  turn: number;
  onReady: () => void;
}

const prefKey = (level: string) => `flow.camera.${level || 'story'}`;

/** Everything there is to see, in rem. */
function extent({ layout, boxes, stubs, banded }: CameraProps) {
  const rects = [...boxes.map((b) => ({ ...layout.at.get(b.id)!, w: b.w, h: b.h })), ...stubs];
  const bands = banded ? layout.bands : [];
  return {
    left: Math.min(...rects.map((r) => r.x), ...bands.map((b) => b.left)),
    right: Math.max(...rects.map((r) => r.x + r.w), ...bands.map((b) => b.right)),
    top: Math.min(layout.top, ...stubs.map((s) => s.y)),
    bottom: Math.max(layout.bottom, ...stubs.map((s) => s.y + s.h)),
  };
}

function firstBeat({ layout, boxes }: CameraProps): BeatBox | undefined {
  const act = layout.bands.find((b) => b.count > 0)?.act;
  const x = (b: BeatBox) => layout.at.get(b.id)!.x;
  return boxes.filter((b) => b.act === act)
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity) || x(a) - x(b))[0] ?? boxes[0];
}

/** The first act's name and the first beat at the top left. Without a zoom, one that reads well. */
function startView(p: CameraProps, width: number, height: number, wanted?: number): Viewport {
  const { layout, banded, rem } = p;
  const { left, top, bottom } = extent(p);
  const head = (banded ? HEADER : 0) + PAD;
  const room = height / rem - head - BELOW;
  const zoom = wanted ?? clamp(room / (bottom - top), MIN_FIRST_ZOOM, 1);
  // Rem on screen from here on. Spare height goes mostly below, so the story sits high.
  let from = left;
  let y = head + Math.max(0, room - (bottom - top) * zoom) * 0.15;
  const first = firstBeat(p);
  if (first) {
    const at = layout.at.get(first.id)!;
    if (PAD + (at.x + first.w - left) * zoom > width / rem - PAD) from = at.x - PAD;
    const beatTop = y + (at.y - top) * zoom;
    const hidden = beatTop + first.h * zoom - (height / rem - BELOW);
    if (hidden > 0) y -= Math.max(0, Math.min(hidden, beatTop - PAD));
  }
  return { x: (PAD - from * zoom) * rem, y: (y - top * zoom) * rem, zoom };
}

function fitView(p: CameraProps, width: number, height: number): Viewport {
  const { banded, rem } = p;
  const { left, right, top, bottom } = extent(p);
  return getViewportForBounds(
    { x: left * rem, y: top * rem, width: (right - left) * rem, height: (bottom - top) * rem }, width, height, MIN_ZOOM, 1,
    { top: `${((banded ? HEADER : 0) + PAD) * rem}px`, bottom: `${BELOW * rem}px`, left: `${PAD * rem}px`, right: `${(banded ? ADD_ACT : PAD) * rem}px` },
  );
}

/** Where she left it, unless the story is no longer there. */
function savedView(p: CameraProps, width: number, height: number): Viewport | undefined {
  const saved = getPref<Partial<Viewport> | null>(prefKey(p.level), null);
  const x = asNumber(saved?.x);
  const y = asNumber(saved?.y);
  const zoom = asNumber(saved?.zoom);
  if (x === undefined || y === undefined || zoom === undefined || zoom <= 0) return undefined;
  const { left, right, top, bottom } = extent(p);
  const seen = right * zoom + x > PAD && left * zoom + x < width / p.rem - PAD && bottom * zoom + y > PAD && top * zoom + y < height / p.rem - PAD;
  return seen ? { x: x * p.rem, y: y * p.rem, zoom: clamp(zoom, MIN_ZOOM, 2) } : undefined;
}

export function Camera(props: CameraProps) {
  const { turn, rem } = props;
  const api = useStoreApi();
  const flow = useReactFlow();
  const now = useRef(props);
  now.current = props;
  const ready = useRef(false);
  /** The last view the canvas chose by itself. Only a view she moved to is worth remembering. */
  const own = useRef<Viewport | null>(null);

  const place = useCallback((v: Viewport) => { own.current = v; void flow.setViewport(v); }, [flow]);
  const size = useCallback(() => { const { width, height } = api.getState(); return [width, height] as const; }, [api]);
  const go = (v: Viewport) => { void flow.setViewport(v, { duration: MOVE_MS }); };

  useEffect(() => {
    const timer = setTimeout(() => {
      const p = now.current;
      const [width, height] = size();
      if (p.boxes.length && width > 0) {
        if (ready.current) void flow.setViewport(startView(p, width, height, flow.getZoom()), { duration: MOVE_MS });
        else place(savedView(p, width, height) ?? startView(p, width, height));
      }
      ready.current = true;
      p.onReady();
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [turn, flow, place, size]);

  // Cards grow with the UI scale; the camera has to follow or the story drifts away.
  const lastRem = useRef(rem);
  useEffect(() => {
    const ratio = rem / lastRem.current;
    lastRem.current = rem;
    if (ratio === 1 || !ready.current) return;
    const { x, y, zoom } = flow.getViewport();
    place({ x: x * ratio, y: y * ratio, zoom });
  }, [rem, flow, place]);

  const remember = useCallback((v: Viewport) => {
    const o = own.current;
    if (!ready.current || (o && Math.abs(o.x - v.x) < 1 && Math.abs(o.y - v.y) < 1 && Math.abs(o.zoom - v.zoom) < 0.001)) return;
    own.current = null;
    const { level, rem: px } = now.current;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    setPref(prefKey(level), { x: round(v.x / px), y: round(v.y / px), zoom: round(v.zoom) });
  }, []);
  useOnViewportChange({ onEnd: remember });

  return (
    <Controls orientation="horizontal" position="bottom-left" showInteractive={false} showFitView={false}>
      <ControlButton className="flow-ctl" onClick={() => go(fitView(now.current, ...size()))}><Icon name="Maximize2" size="sm" />Fit</ControlButton>
      <ControlButton className="flow-ctl" onClick={() => go(startView(now.current, ...size(), 1))}><Icon name="Flag" size="sm" />Start</ControlButton>
    </Controls>
  );
}
