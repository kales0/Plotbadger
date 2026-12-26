// Structural pieces: Card, Section, ViewHeader, Toolbar, ResizeHandle, SplitPane.

import { useCallback, useId, useRef, useState } from 'react';
import type { HTMLAttributes, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { Hue } from '../../shared/types.ts';
import { clamp, cx, remPx } from '../lib/util.ts';
import { useGlobalPref, usePref } from '../lib/prefs.ts';
import { Icon } from './Icon.tsx';
import { Badge, IconTile } from './Chip.tsx';

/** White surface with a hairline border. hue adds a tinted top edge; interactive adds hover lift. */
export function Card({ hue, interactive, pad = true, className, children, ...rest }: { hue?: Hue; interactive?: boolean; pad?: boolean } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cx('ui-card', hue && 'has-hue', interactive && 'is-interactive', pad && 'is-padded', className)} data-hue={hue} {...rest}>
      {children}
    </div>
  );
}

export interface SectionProps {
  title: ReactNode;
  icon?: string;
  hue?: Hue;
  count?: number;
  /** Right-aligned controls in the header. */
  actions?: ReactNode;
  children: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  /** Remember open/closed under this key (per project). */
  prefKey?: string;
  /** Quiet text beside the title while collapsed. */
  hint?: ReactNode;
  className?: string;
}

/** Titled group, optionally collapsible with remembered state. */
export function Section({ title, icon, hue, count, actions, children, collapsible, defaultOpen = true, prefKey, hint, className }: SectionProps) {
  const [saved, setSaved] = usePref<boolean | null>(`section.${prefKey ?? '-'}`, null);
  const [local, setLocal] = useState(defaultOpen);
  const open = !collapsible || (prefKey ? saved ?? defaultOpen : local);
  const toggle = () => (prefKey ? setSaved(!open) : setLocal(!open));
  const id = useId();
  const head = (
    <>
      {collapsible && <Icon name="ChevronRight" size="sm" className="ui-section-chevron" />}
      {icon && <Icon name={icon} size="md" className="ui-section-icon" />}
      <span className="title">{title}</span>
      {count !== undefined && count > 0 && <Badge hue={hue}>{count}</Badge>}
      {!open && hint && <span className="meta truncate">{hint}</span>}
    </>
  );
  return (
    <section className={cx('ui-section', open && 'is-open', className)} data-hue={hue}>
      <header className="ui-section-head">
        {collapsible
          ? <button type="button" className="ui-section-toggle" aria-expanded={open} aria-controls={id} onClick={toggle}>{head}</button>
          : <div className="ui-section-toggle">{head}</div>}
        {actions && <div className="row ui-section-actions">{actions}</div>}
      </header>
      {open && <div className="ui-section-body" id={id}>{children}</div>}
    </section>
  );
}

export interface ViewHeaderProps {
  title: ReactNode;
  icon?: string;
  hue?: Hue;
  /** Right-aligned buttons. */
  actions?: ReactNode;
  /** Second row, usually a <Toolbar>. */
  children?: ReactNode;
}

/** The standard header at the top of every view. */
export function ViewHeader({ title, icon, hue = 'slate', actions, children }: ViewHeaderProps) {
  return (
    <header className="ui-viewhead">
      <div className="ui-viewhead-row">
        {icon && <IconTile icon={icon} hue={hue} size="lg" />}
        <div className="ui-viewhead-text">
          <h1 className="head">{title}</h1>
        </div>
        {actions && <div className="row wrap ui-viewhead-actions">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

/** Horizontal strip of controls that wraps. Use <span className="spacer" /> to push items right. */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('ui-toolbar', className)} role="group">{children}</div>;
}

export interface ResizeHandleProps {
  /** Which side of the resized panel the handle sits on. */
  side: 'left' | 'right';
  /** Current panel width in rem. */
  width: number;
  min?: number;
  max?: number;
  onResize: (rem: number) => void;
  /** Double-click calls this. */
  onReset?: () => void;
  label?: string;
}

/** Draggable vertical edge. Widths are in rem so they follow the UI scale. Arrow keys work too. */
export function ResizeHandle({ side, width, min = 16, max = 80, onResize, onReset, label = 'Resize panel' }: ResizeHandleProps) {
  const drag = useRef<{ x: number; width: number; rem: number } | null>(null);
  const dir = side === 'left' ? -1 : 1;
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, width, rem: remPx() };
    document.body.classList.add('is-resizing');
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (d) onResize(clamp(d.width + (dir * (e.clientX - d.x)) / d.rem, min, max));
  };
  const end = () => { drag.current = null; document.body.classList.remove('is-resizing'); };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    onResize(clamp(width + dir * (e.key === 'ArrowRight' ? 1 : -1), min, max));
  };
  return (
    <div
      className={cx('ui-resize', `is-${side}`)}
      role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0}
      aria-valuenow={Math.round(width)} aria-valuemin={min} aria-valuemax={max}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onKeyDown={onKey} onDoubleClick={onReset}
    />
  );
}

export interface SplitPaneProps {
  /** Which side has the fixed, resizable width. */
  side?: 'left' | 'right';
  /** Panel content. */
  panel: ReactNode;
  /** Main content, takes the rest. */
  children: ReactNode;
  /** Remembered under this key, in rem. */
  prefKey: string;
  defaultWidth?: number;
  min?: number;
  max?: number;
}

/** Main area plus a resizable side panel with a remembered width. */
export function SplitPane({ side = 'right', panel, children, prefKey, defaultWidth = 22, min = 14, max = 48 }: SplitPaneProps) {
  const [width, setWidth] = useGlobalPref(`split.${prefKey}`, defaultWidth);
  const reset = useCallback(() => setWidth(defaultWidth), [setWidth, defaultWidth]);
  const aside = (
    <aside className="ui-split-panel" style={{ width: `${width}rem` }}>
      <ResizeHandle side={side === 'right' ? 'left' : 'right'} width={width} min={min} max={max} onResize={setWidth} onReset={reset} />
      <div className="ui-split-scroll">{panel}</div>
    </aside>
  );
  return (
    <div className="ui-split">
      {side === 'left' && aside}
      <div className="ui-split-main">{children}</div>
      {side === 'right' && aside}
    </div>
  );
}
