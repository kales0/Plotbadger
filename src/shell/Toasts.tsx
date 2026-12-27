import { useEffect, useRef, useState } from 'react';
import type { Hue } from '../../shared/types.ts';
import { useRoute } from '../lib/router.ts';
import { dismissToast, useToasts } from '../lib/toast.ts';
import type { ToastItem, ToastTone } from '../lib/toast.ts';
import { cx } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { IconTile } from '../ui/Chip.tsx';

const TONES: Record<ToastTone, { icon: string; hue: Hue }> = {
  info: { icon: 'Info', hue: 'slate' },
  ok: { icon: 'Check', hue: 'mint' },
  error: { icon: 'TriangleAlert', hue: 'coral' },
  agent: { icon: 'Bot', hue: 'butter' },
};

const WITH_ACTION_MS = 10_000;

function Toast({ item }: { item: ToastItem }) {
  const tone = TONES[item.tone ?? 'info'];
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const asked = item.duration ?? (item.tone === 'error' ? 8000 : 4000);
  // One with something to click stays long enough to read the sentence and decide. 0 still means until dismissed.
  const duration = item.action && asked ? Math.max(asked, WITH_ACTION_MS) : asked;
  const { gone } = item;
  // The time starts again when the pointer leaves it and when the focus leaves its buttons.
  useEffect(() => {
    if (gone || hover || focus || !duration) return;
    const t = setTimeout(() => dismissToast(item.id), duration);
    return () => clearTimeout(t);
  }, [item.id, gone, duration, hover, focus]);
  // One that has left keeps its room, unseen, while others are shown above it.
  return (
    <div
      className={cx('toast', gone && 'is-gone')} role={gone ? undefined : item.tone === 'error' ? 'alert' : 'status'} aria-hidden={gone || undefined}
      onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false); }}
    >
      <IconTile icon={item.icon ?? tone.icon} hue={item.hue ?? tone.hue} />
      <div className="grow">
        <div className="clamp-2">{item.message}</div>
        {item.detail && <div className="meta clamp-2">{item.detail}</div>}
      </div>
      {item.action && <Button size="sm" variant="ghost" onClick={() => { item.action?.run(); dismissToast(item.id); }}>{item.action.label}</Button>}
      <IconButton icon="X" size="sm" label="Dismiss" onClick={() => dismissToast(item.id)} />
    </div>
  );
}

export function Toasts() {
  const items = useToasts((s) => s.items);
  // A message about one project says nothing on another, and its button would act on the wrong one.
  const { slug } = useRoute();
  const shown = useRef(slug);
  useEffect(() => {
    if (shown.current === slug) return;
    shown.current = slug;
    useToasts.setState({ items: [] });
  }, [slug]);
  // The first is at the bottom and a new one goes on top, so a toast stays where it appeared.
  return <div className="toasts" aria-live="polite">{items.map((t) => <Toast key={t.slot} item={t} />)}</div>;
}
