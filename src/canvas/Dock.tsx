// What opens over a diagram when something on it is picked: what the page has to say about it, across the whole
// stage, sliding up from its foot. Back (or Close, Escape, or the browser's Back button) returns to the diagram as
// it was left.
//
//   <div className="cv-stage">
//     <div className="cv-stage-main">…the canvas…</div>
//     <Dock open={!!id} label="Selected entry">{id && <><DockEntryHead id={id} onClose={close} /><div className="cv-dock-body">…</div></>}</Dock>
//   </div>
//
// Not exported from canvas/index.ts: this file reads from entity/, and the canvas kit is read from there.

import type { ReactNode } from 'react';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { EntityActions, EntityTile, MarkdownEditor, ReviewDot, useFlash } from '../entity/index.ts';
import { useBackCloses, useEscape } from '../lib/overlay.ts';
import { patchEntity, useEntity } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { Button, IconButton } from '../ui/index.ts';
import { AgentFlag } from '../views/review/AskAgent.tsx';

/** Slides up over the stage and covers it. */
export function Dock({ open, label, children }: { open: boolean; label: string; children: ReactNode }) {
  return open ? <section className="cv-dock" aria-label={label}>{children}</section> : null;
}

/** First Escape leaves the field being edited, the next one goes back to the diagram. */
function leave(onClose: () => void) {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest('.cv-dock') && el.matches('input, textarea, select')) el.blur();
  else onClose();
}

/** The line at the top of a dock: Back first, Close at its right end. */
export function DockHead({ onClose, className, children }: { onClose: () => void; className?: string; children: ReactNode }) {
  useEscape(true, () => leave(onClose));
  useBackCloses(onClose);
  return (
    <header className={cx('cv-dock-head', className)}>
      <Button size="sm" variant="ghost" icon="ArrowLeft" className="cv-dock-back" onClick={onClose}>Back</Button>
      {children}
      <IconButton icon="X" label="Close (Esc)" onClick={onClose} />
    </header>
  );
}

/**
 * The head of a dock that shows one entry: what it is, its name, then what the page adds (a status, a certainty),
 * and at the right the flag, the "⋯" menu and Close. The text under it leaves those out.
 */
export function DockEntryHead({ id, kind, onClose, children }: {
  id: string;
  /** What the page calls it, where that says more than the name of its collection. */
  kind?: string;
  onClose: () => void; children?: ReactNode;
}) {
  const e = useEntity(id);
  const flash = useFlash(id);
  if (!e) return null;
  const def = COLLECTION_BY_KEY[e.type];
  return (
    <DockHead onClose={onClose} className={flash ? 'flash' : undefined}>
      <EntityTile entity={e} />
      <span className="meta">{kind ?? def?.singular}</span>
      <div className="cv-dock-name"><MarkdownEditor key={id} singleLine className="title" value={e.name} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
      <ReviewDot id={id} />
      {children}
      <span className="spacer" />
      {/* A note being written for one entry must not carry over to the next. */}
      <AgentFlag key={id} id={id} size="md" />
      <EntityActions id={id} size="md" />
    </DockHead>
  );
}

/** What a sheet under a DockEntryHead leaves to the head. Add these to its `omit`. */
export const IN_DOCK_HEAD = ['name', 'flag', 'menu'];
