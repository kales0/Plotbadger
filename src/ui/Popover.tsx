// Floating panels: Popover, usePopover, Menu.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, Ref, RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Hue } from '../../shared/types.ts';
import { clamp, cx } from '../lib/util.ts';
import { useEscape } from '../lib/overlay.ts';
import { Icon } from './Icon.tsx';

/** An element, or anything that can say where it is (a caret, a canvas node). */
export interface Anchor { getBoundingClientRect(): { top: number; left: number; right: number; bottom: number; width: number; height: number } }

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  anchor: Anchor | null;
  placement?: 'bottom-start' | 'bottom-end' | 'top-start' | 'right-start';
  /** CSS width, e.g. "20rem". */
  width?: string;
  /** Match at least the anchor's width. */
  matchWidth?: boolean;
  className?: string;
  label?: string;
  children: ReactNode;
}

const GAP = 6;
const EDGE = 8;

/** Panel attached to an anchor; flips and shifts to stay on screen; closes on outside click and Escape. */
export function Popover({ open, onClose, anchor, placement = 'bottom-start', width, matchWidth, className, label, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const inside = useRef(false);
  useEscape(open, () => {
    if (anchor instanceof HTMLElement && ref.current?.contains(document.activeElement)) anchor.focus();
    onClose();
  });

  const place = useCallback(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const a = anchor.getBoundingClientRect();
    if (matchWidth) el.style.minWidth = `${a.width}px`;
    el.style.maxHeight = '';
    const { offsetWidth: w, offsetHeight: h } = el;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = placement === 'bottom-end' ? a.right - w : placement === 'right-start' ? a.right + GAP : a.left;
    if (placement === 'right-start' && left + w > vw - EDGE) left = a.left - w - GAP;
    let top: number;
    if (placement === 'right-start') {
      top = clamp(a.top, EDGE, Math.max(EDGE, vh - h - EDGE));
      el.style.maxHeight = `${vh - 2 * EDGE}px`;
    } else {
      const below = vh - a.bottom - GAP - EDGE;
      const above = a.top - GAP - EDGE;
      const up = placement === 'top-start' ? above >= h || above > below : below < h && above > below;
      const room = Math.max(120, up ? above : below);
      top = up ? a.top - GAP - Math.min(h, room) : a.bottom + GAP;
      el.style.maxHeight = `${room}px`;
    }
    el.style.left = `${clamp(left, EDGE, Math.max(EDGE, vw - w - EDGE))}px`;
    el.style.top = `${top}px`;
  }, [anchor, placement, matchWidth]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    const el = ref.current;
    const watcher = new ResizeObserver(place);
    if (el) watcher.observe(el);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      watcher.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    // React events bubble through portals, so a click in a nested popover also sets `inside`.
    const onDown = (e: Event) => {
      const within = inside.current;
      inside.current = false;
      if (within) return;
      if (anchor instanceof Node && e.target instanceof Node && anchor.contains(e.target)) return;
      onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, onClose, anchor]);

  if (!open || !anchor) return null;
  return createPortal(
    <div
      ref={ref}
      className={cx('ui-popover', className)}
      style={{ width }}
      role="dialog"
      aria-label={label}
      onPointerDownCapture={() => { inside.current = true; }}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  );
}

export interface TriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  'aria-expanded': boolean;
  'aria-haspopup': 'dialog' | 'menu' | 'listbox';
}

/** State for a popover and the props for its trigger button. */
export function usePopover(): { open: boolean; anchor: HTMLButtonElement | null; trigger: TriggerProps; close: () => void; show: () => void } {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  const show = useCallback(() => setOpen(true), []);
  return { open, anchor, close, show, trigger: { ref: setAnchor, onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'dialog' } };
}

export type MenuItem =
  | { label: ReactNode; onSelect: () => void; icon?: string; hue?: Hue; hint?: ReactNode; danger?: boolean; checked?: boolean; disabled?: boolean; keepOpen?: boolean }
  | { heading: string }
  | 'divider';

export interface MenuProps {
  items: MenuItem[] | (() => MenuItem[]);
  /** Render the trigger: (props) => <Button {...props}>More</Button> */
  trigger: (props: TriggerProps) => ReactNode;
  placement?: PopoverProps['placement'];
  width?: string;
  label?: string;
  /** A text box under the items for something that is not among them. Enter closes the menu and passes the trimmed text on. */
  create?: { label: string; onCreate: (text: string) => void };
}

/** Move focus among the enabled buttons inside a container with the arrow keys. */
export function moveFocus(e: KeyboardEvent, container: RefObject<HTMLElement | null>, selector = 'button:not(:disabled)'): void {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step || !container.current) return;
  const all = [...container.current.querySelectorAll<HTMLElement>(selector)];
  if (!all.length) return;
  e.preventDefault();
  const at = all.indexOf(document.activeElement as HTMLElement);
  all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length].focus();
}

/** Escape clears the text first; with nothing typed it is left to the menu, which closes. */
function CreateBox({ label, onCreate }: { label: string; onCreate: (text: string) => void }) {
  const [text, setText] = useState('');
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) { e.stopPropagation(); return; }
    if (e.key === 'Escape' && text) { e.preventDefault(); setText(''); }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (text.trim()) onCreate(text.trim());
  };
  return (
    <div className="ui-menu-create">
      <input type="text" autoComplete="off" className="ui-input" aria-label={label.replace(/…$/, '')} placeholder={label} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
    </div>
  );
}

const STOPS = 'button:not(:disabled), .ui-menu-create input';

/** Dropdown menu. items: actions, {heading}, or 'divider'. checked shows a tick. */
export function Menu({ items, trigger, placement = 'bottom-start', width, label, create }: MenuProps) {
  const pop = usePopover();
  const list = useRef<HTMLDivElement>(null);
  const { open, anchor } = pop;
  useEffect(() => {
    if (open) (list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>(STOPS))?.focus({ preventScroll: true });
  }, [open]);
  const all = open ? (typeof items === 'function' ? items() : items) : [];
  return (
    <>
      {trigger({ ...pop.trigger, 'aria-haspopup': 'menu' })}
      <Popover open={open} onClose={pop.close} anchor={anchor} placement={placement} width={width} label={label} className="ui-menu">
        <div ref={list} onKeyDown={(e) => moveFocus(e, list, STOPS)}>
          <div role="menu">
            {all.map((it, i) => {
              if (it === 'divider') return <hr key={i} className="ui-menu-divider" />;
              if ('heading' in it) return <div key={i} className="ui-menu-heading label">{it.heading}</div>;
              return (
                <button
                  key={i}
                  type="button"
                  role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={it.checked}
                  className={cx('ui-menu-item', it.danger && 'is-danger')}
                  data-hue={it.hue}
                  disabled={it.disabled}
                  onClick={() => {
                    if (!it.keepOpen) { pop.close(); anchor?.focus(); }
                    it.onSelect();
                  }}
                >
                  {it.icon && <Icon name={it.icon} />}
                  <span className="ui-menu-label">{it.label}</span>
                  {it.hint && <span className="meta">{it.hint}</span>}
                  {it.checked && <Icon name="Check" size="sm" />}
                </button>
              );
            })}
          </div>
          {create && <CreateBox label={create.label} onCreate={(text) => { pop.close(); anchor?.focus(); create.onCreate(text); }} />}
        </div>
      </Popover>
    </>
  );
}
