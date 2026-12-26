// Dialogs: Modal, ConfirmDialog and the promise-based confirm().

import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { Hue } from '../../shared/types.ts';
import { cx } from '../lib/util.ts';
import { useEscape } from '../lib/overlay.ts';
import { Button, IconButton } from './Button.tsx';
import { IconTile } from './Chip.tsx';

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Keep focus inside while open and give it back afterwards. */
function useFocusTrap(open: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('input, textarea') ?? el).focus();
    return () => { if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true }); };
  }, [open]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || !ref.current) return;
    // A popover opened from the dialog lives outside it in the DOM; leave its Tab order alone.
    if (!ref.current.contains(e.target as Node)) return;
    const all = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!all.length) return;
    const edge = e.shiftKey ? all[0] : all[all.length - 1];
    if (document.activeElement === edge || document.activeElement === ref.current) {
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0]).focus();
    }
  };
  return { ref, onKeyDown };
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  icon?: string;
  hue?: Hue;
  /** Buttons, right-aligned at the bottom. */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  children?: ReactNode;
  className?: string;
}

/** Centred dialog. size: sm | md | lg. Mark the field to focus with data-autofocus or autoFocus. */
export function Modal({ open, onClose, title, icon, hue, footer, size = 'md', children, className }: ModalProps) {
  useEscape(open, onClose);
  const trap = useFocusTrap(open);
  const pressedBackdrop = useRef(false);
  if (!open) return null;
  return createPortal(
    <div
      className="ui-overlay"
      onPointerDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { e.stopPropagation(); if (pressedBackdrop.current && e.target === e.currentTarget) onClose(); }}
    >
      <div ref={trap.ref} onKeyDown={trap.onKeyDown} className={cx('ui-modal', `is-${size}`, className)} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1}>
        {title && (
          <header className="ui-modal-head">
            {icon && <IconTile icon={icon} hue={hue} />}
            <h2 className="title grow">{title}</h2>
            <IconButton icon="X" label="Close" size="sm" onClick={onClose} />
          </header>
        )}
        <div className="ui-modal-body">{children}</div>
        {footer && <footer className="ui-modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
}

/** Yes/no dialog, controlled. Prefer confirm() below. */
export function ConfirmDialog({ open, onAnswer, title, message, confirmLabel = 'OK', cancelLabel = 'Cancel', danger }: ConfirmOptions & { open: boolean; onAnswer: (yes: boolean) => void }) {
  return (
    <Modal open={open} onClose={() => onAnswer(false)} size="sm" title={title} footer={(
      <>
        <Button variant="ghost" onClick={() => onAnswer(false)}>{cancelLabel}</Button>
        <Button variant={danger ? 'danger' : 'primary'} data-autofocus onClick={() => onAnswer(true)}>{confirmLabel}</Button>
      </>
    )}>
      {message && <div className="muted">{message}</div>}
    </Modal>
  );
}

const useConfirm = create<{ ask: (ConfirmOptions & { resolve: (yes: boolean) => void }) | null }>(() => ({ ask: null }));

/** Ask a yes/no question: if (await confirm({ title: 'Delete?', danger: true })) … */
export function confirm(options: ConfirmOptions): Promise<boolean> {
  useConfirm.getState().ask?.resolve(false);
  return new Promise((resolve) => useConfirm.setState({ ask: { ...options, resolve } }));
}

/** Rendered once by the app shell. */
export function ConfirmHost() {
  const ask = useConfirm((s) => s.ask);
  if (!ask) return null;
  const { resolve, ...options } = ask;
  return <ConfirmDialog open {...options} onAnswer={(yes) => { useConfirm.setState({ ask: null }); resolve(yes); }} />;
}
