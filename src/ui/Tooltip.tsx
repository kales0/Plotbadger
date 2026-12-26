// Tooltips: one floating label for the whole app, driven by pointer and keyboard focus.

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { clamp } from '../lib/util.ts';

const useTip = create<{ label: ReactNode; anchor: Element | null }>(() => ({ label: null, anchor: null }));
let timer: ReturnType<typeof setTimeout> | undefined;

function show(label: ReactNode, anchor: Element, delay: number) {
  clearTimeout(timer);
  timer = setTimeout(() => { if (anchor.isConnected) useTip.setState({ label, anchor }); }, delay);
}

function hide() {
  clearTimeout(timer);
  if (useTip.getState().anchor) useTip.setState({ label: null, anchor: null });
}

/** Spread onto any element to give it a tooltip without a wrapper: <button {...tipProps('Copy id')}>. */
export function tipProps(label: ReactNode) {
  if (!label) return {};
  return {
    onPointerEnter: (e: React.PointerEvent<Element>) => { if (e.pointerType !== 'touch') show(label, e.currentTarget, 350); },
    onPointerLeave: hide,
    onPointerDown: hide,
    onFocus: (e: React.FocusEvent<Element>) => { if (e.currentTarget.matches(':focus-visible')) show(label, e.currentTarget, 350); },
    onBlur: hide,
  };
}

/** Wraps children in an inline span with a tooltip. label: text or nodes. */
export function Tooltip({ label, children, className }: { label: ReactNode; children: ReactNode; className?: string }) {
  return <span className={`ui-tip-anchor ${className ?? ''}`} {...tipProps(label)}>{children}</span>;
}

/** Rendered once by the app shell. */
export function TooltipHost() {
  const { label, anchor } = useTip();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const a = anchor.getBoundingClientRect();
    const t = el.getBoundingClientRect();
    const above = a.top - t.height - 6;
    el.style.top = `${above > 4 ? above : a.bottom + 6}px`;
    el.style.left = `${clamp(a.left + a.width / 2 - t.width / 2, 6, window.innerWidth - t.width - 6)}px`;
  }, [label, anchor]);
  // An anchor can vanish or move without a pointerleave (a row re-renders, a menu closes, the view
  // changes). While a tip is up, drop it as soon as the pointer is no longer over a live anchor.
  useEffect(() => {
    if (!anchor) return;
    const check = (e: Event) => {
      if (!anchor.isConnected || !(e.target instanceof Node) || !anchor.contains(e.target)) hide();
    };
    const gone = window.setInterval(() => { if (!anchor.isConnected) hide(); }, 400);
    document.addEventListener('pointermove', check, true);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('hashchange', hide);
    window.addEventListener('blur', hide);
    return () => {
      window.clearInterval(gone);
      document.removeEventListener('pointermove', check, true);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('hashchange', hide);
      window.removeEventListener('blur', hide);
    };
  }, [anchor]);
  if (!anchor || !label) return null;
  return createPortal(<div ref={ref} className="ui-tip" role="tooltip">{label}</div>, document.body);
}
