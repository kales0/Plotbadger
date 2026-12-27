// What opens under a diagram when something on it is picked: the entry across the whole width, with the diagram
// above it. The diagram keeps its width and gives up some height; KeepInView keeps the picked card above the dock.
//
//   <div className="cv-stage">
//     <div className="cv-stage-main">…the canvas…</div>
//     <Dock open={!!id} label="Selected entry">{id && <><DockEntryHead id={id} onClose={close} /><div className="cv-dock-body">…</div></>}</Dock>
//   </div>
//
// Not exported from canvas/index.ts: this file reads from entity/, and the canvas kit is read from there.

import { useRef } from 'react';
import type { ReactNode } from 'react';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { EntityActions, MarkdownEditor, ReviewDot, Slide, useFlash } from '../entity/index.ts';
import { openEntity } from '../lib/router.ts';
import { patchEntity, useEntity } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { IconButton, IconTile } from '../ui/index.ts';
import { AgentFlag } from '../views/review/AskAgent.tsx';

/** Slides up from the bottom of the stage. What it held last stays on show while it slides shut. */
export function Dock({ open, label, children }: { open: boolean; label: string; children: ReactNode }) {
  const last = useRef<ReactNode>(null);
  if (open) last.current = children;
  return <Slide open={open} className="cv-dock-slide"><section className="cv-dock" aria-label={label}>{last.current}</section></Slide>;
}

/** The line at the top of a dock, with Close at its right end. */
export function DockHead({ onClose, className, children }: { onClose: () => void; className?: string; children: ReactNode }) {
  return (
    <header className={cx('cv-dock-head', className)}>
      {children}
      <IconButton icon="X" label="Close" onClick={onClose} />
    </header>
  );
}

/**
 * The head of a dock that shows one entry: what it is, its name, then what the page adds (a status, a certainty),
 * and at the right the flag, the "⋯" menu, "Open in panel" and Close. The text under it leaves those out.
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
      <IconTile icon={def?.icon ?? 'Circle'} hue={def?.hue} size="sm" />
      <span className="meta">{kind ?? def?.singular}</span>
      <div className="cv-dock-name"><MarkdownEditor key={id} singleLine className="title" value={e.name} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
      <ReviewDot id={id} />
      {children}
      <span className="spacer" />
      {/* A note being written for one entry must not carry over to the next. */}
      <AgentFlag key={id} id={id} size="md" />
      <EntityActions id={id} size="md" />
      <IconButton icon="PanelRight" label="Open in panel" onClick={() => openEntity(id)} />
    </DockHead>
  );
}

/** What a sheet under a DockEntryHead leaves to the head. Add these to its `omit`. */
export const IN_DOCK_HEAD = ['name', 'flag', 'menu'];
