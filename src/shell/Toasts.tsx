import { useEffect, useState } from 'react';
import type { Hue } from '../../shared/types.ts';
import { dismissToast, useToasts } from '../lib/toast.ts';
import type { ToastItem, ToastTone } from '../lib/toast.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { IconTile } from '../ui/Chip.tsx';

const TONES: Record<ToastTone, { icon: string; hue: Hue }> = {
  info: { icon: 'Info', hue: 'slate' },
  ok: { icon: 'Check', hue: 'mint' },
  error: { icon: 'TriangleAlert', hue: 'coral' },
  agent: { icon: 'Bot', hue: 'butter' },
};

function Toast({ item }: { item: ToastItem }) {
  const tone = TONES[item.tone ?? 'info'];
  const [hover, setHover] = useState(false);
  const duration = item.duration ?? (item.tone === 'error' ? 8000 : 4000);
  useEffect(() => {
    if (hover || !duration) return;
    const t = setTimeout(() => dismissToast(item.id), duration);
    return () => clearTimeout(t);
  }, [item.id, duration, hover]);
  return (
    <div className="toast" role={item.tone === 'error' ? 'alert' : 'status'} onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)}>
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
  // Keyed toasts keep their place so an updating message does not re-enter.
  return <div className="toasts" aria-live="polite">{items.map((t) => <Toast key={t.key ?? t.id} item={t} />)}</div>;
}
