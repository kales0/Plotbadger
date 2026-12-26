import type { MouseEvent, ReactNode } from 'react';
import type { Hue } from '../../shared/types.ts';
import { cx } from '../lib/util.ts';
import { Icon } from './Icon.tsx';

export interface ChipProps {
  hue?: Hue;
  icon?: string;
  children: ReactNode;
  /** A small picture shown in place of the icon. */
  image?: string;
  /** Makes the chip a button. */
  onClick?: (e: MouseEvent) => void;
  /** Adds a small x that calls this. */
  onRemove?: () => void;
  removeLabel?: string;
  /** outline = quiet, transparent fill. */
  outline?: boolean;
  /** Dashed, struck look for things that do not exist. */
  broken?: boolean;
  title?: string;
  className?: string;
}

/** Pastel pill. Optional icon, click and remove. */
export function Chip({ hue = 'slate', icon, image, children, onClick, onRemove, removeLabel, outline, broken, title, className }: ChipProps) {
  const inner = <>{image ? <img className="ui-chip-img" src={image} alt="" loading="lazy" draggable={false} /> : icon && <Icon name={icon} size="sm" />}<span className="ui-chip-label">{children}</span></>;
  return (
    <span className={cx('ui-chip', outline && 'is-outline', broken && 'is-broken', className)} data-hue={hue} title={title}>
      {onClick
        ? <button type="button" className="ui-chip-main" onClick={(e) => { e.stopPropagation(); onClick(e); }}>{inner}</button>
        : <span className="ui-chip-main">{inner}</span>}
      {onRemove && (
        <button type="button" className="ui-chip-x" aria-label={removeLabel ?? 'Remove'} onClick={(e) => { e.stopPropagation(); onRemove(); }}>
          <Icon name="X" size="sm" />
        </button>
      )}
    </span>
  );
}

/** Tiny count or marker. hue tints it; solid uses the accent colour. */
export function Badge({ children, hue, solid, title }: { children: ReactNode; hue?: Hue; solid?: boolean; title?: string }) {
  return <span className={cx('ui-badge', solid && 'is-solid')} data-hue={hue} title={title}>{children}</span>;
}

/** Square pastel tile holding an icon; the visual mark of a collection. size: sm | md | lg. */
export function IconTile({ icon, hue = 'slate', size = 'md' }: { icon: string; hue?: Hue; size?: 'sm' | 'md' | 'lg' }) {
  return <span className={cx('ui-tile', `is-${size}`)} data-hue={hue}><Icon name={icon} size={size === 'lg' ? 'lg' : size === 'sm' ? 'sm' : 'md'} /></span>;
}
