// Choosing which part of a picture becomes the project icon: drag to place it, zoom with the slider.

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Button, Modal } from '../../ui/index.ts';

const OUT = 512;
const MAX_ZOOM = 4;

interface Picture { url: string; w: number; h: number }
/** The middle of the square, in picture pixels. */
interface Middle { x: number; y: number }

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The side of the chosen square in picture pixels, and its middle kept inside the picture. */
function frame(p: Picture, zoom: number, at: Middle): { side: number; x: number; y: number } {
  const side = Math.min(p.w, p.h) / zoom;
  return { side, x: clamp(at.x, side / 2, p.w - side / 2), y: clamp(at.y, side / 2, p.h - side / 2) };
}

/**
 * Shows the picture behind a square window. `onSave` gets the chosen square as a PNG of at most 512 pixels;
 * `onUnreadable` is called instead of opening when the browser cannot show the file as a picture.
 */
export function IconCrop({ file, onCancel, onSave, onUnreadable }: { file: File; onCancel: () => void; onSave: (icon: Blob) => void; onUnreadable: () => void }) {
  const [picture, setPicture] = useState<Picture>();
  const [zoom, setZoom] = useState(1);
  const [at, setAt] = useState<Middle>({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const unreadable = useRef(onUnreadable);
  unreadable.current = onUnreadable;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.onload = () => {
      if (!probe.naturalWidth || !probe.naturalHeight) { unreadable.current(); return; }
      setPicture({ url, w: probe.naturalWidth, h: probe.naturalHeight });
      setAt({ x: probe.naturalWidth / 2, y: probe.naturalHeight / 2 });
    };
    probe.onerror = () => unreadable.current();
    probe.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!picture) return null;
  const f = frame(picture, zoom, at);
  /** Screen pixels per picture pixel. Read when needed: the window's size follows the interface scale. */
  const scale = (): number => (view.current?.clientWidth ?? 1) / f.side;
  const move = (dx: number, dy: number) => setAt({ x: f.x + dx, y: f.y + dy });

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const s = scale();
    move((drag.current.x - e.clientX) / s, (drag.current.y - e.clientY) / s);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const onUp = () => { drag.current = null; };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = f.side / 25;
    const by: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const d = by[e.key];
    if (!d) return;
    e.preventDefault();
    move(d[0], d[1]);
  };

  const save = () => {
    if (!img.current || busy) return;
    setBusy(true);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = Math.max(1, Math.min(OUT, Math.round(f.side)));
    const pen = canvas.getContext('2d');
    if (!pen) { setBusy(false); return; }
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(img.current, f.x - f.side / 2, f.y - f.side / 2, f.side, f.side, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => { if (blob) onSave(blob); else setBusy(false); }, 'image/png');
  };

  // Percentages keep the picture in place whatever size the window is drawn at.
  const size = (n: number): string => `${(n / f.side) * 100}%`;
  return (
    <Modal open onClose={onCancel} size="sm" title="Project icon" icon="Crop"
      footer={<><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button variant="primary" busy={busy} onClick={save}>Save</Button></>}>
      <div className="crop">
        <div ref={view} className="crop-view" tabIndex={0} role="img" aria-label="The part of the picture that becomes the icon. Drag it, or use the arrow keys, to move it."
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onKeyDown={onKey}
          onWheel={(e) => setZoom((z) => clamp(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), 1, MAX_ZOOM))}>
          <img ref={img} src={picture.url} alt="" draggable={false}
            style={{ width: size(picture.w), height: size(picture.h), left: size(f.side / 2 - f.x), top: size(f.side / 2 - f.y) }} />
        </div>
        <label className="crop-zoom">
          <span className="meta">Zoom</span>
          <input type="range" min={1} max={MAX_ZOOM} step={0.01} value={zoom} data-autofocus onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
      </div>
    </Modal>
  );
}
