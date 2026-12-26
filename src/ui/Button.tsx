import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import type { Hue } from '../../shared/types.ts';
import { cx } from '../lib/util.ts';
import { Icon } from './Icon.tsx';
import { Spinner } from './Feedback.tsx';
import { tipProps } from './Tooltip.tsx';

export type ButtonVariant = 'primary' | 'soft' | 'ghost' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md';
  /** Lucide icon name before / after the label. */
  icon?: string;
  iconEnd?: string;
  /** Tints a soft button with a pastel hue. */
  hue?: Hue;
  busy?: boolean;
  /** Tooltip text. */
  tip?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

/** Text button. variant: primary | soft (default) | ghost | danger; size: sm | md. */
export function Button({ variant = 'soft', size = 'md', icon, iconEnd, hue, busy, tip, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx('ui-btn', `is-${variant}`, `is-${size}`, className)}
      data-hue={hue}
      disabled={disabled || busy}
      {...tipProps(tip)}
      {...rest}
    >
      {busy ? <Spinner size="sm" /> : icon && <Icon name={icon} size={size === 'sm' ? 'sm' : 'md'} />}
      {children !== undefined && children !== null && <span className="ui-btn-label">{children}</span>}
      {iconEnd && <Icon name={iconEnd} size="sm" />}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: string;
  /** Required: read by screen readers and shown as the tooltip. */
  label: string;
  size?: 'sm' | 'md';
  variant?: 'ghost' | 'soft' | 'danger';
  /** Pressed/selected look. */
  active?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Square icon-only button with a tooltip. */
export function IconButton({ icon, label, size = 'md', variant = 'ghost', active, className, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      className={cx('ui-iconbtn', `is-${variant}`, `is-${size}`, active && 'is-active', className)}
      aria-label={label}
      aria-pressed={active}
      {...tipProps(label)}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 'sm' : 'lg'} />
    </button>
  );
}
