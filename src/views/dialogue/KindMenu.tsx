// Choosing the kind of an exchange: for a new one ("+") or an existing one (its icon).

import type { ReactNode } from 'react';
import { Chip, Icon, Menu, tipProps } from '../../ui/index.ts';
import type { MenuItem, MenuProps } from '../../ui/index.ts';
import { KINDS, kindOf } from './kinds.ts';

const items = (onPick: (kind: string) => void, current?: string): MenuItem[] => KINDS.map((k) => ({
  label: <Chip hue={k.hue} icon={k.icon}>{k.label}</Chip>,
  ...(current === undefined ? {} : { checked: k.value === current }),
  onSelect: () => onPick(k.value),
}));

/** Anything that adds an exchange; asks which kind first. */
export function AddMenu({ onPick, trigger, placement }: { onPick: (kind: string) => void; trigger: MenuProps['trigger']; placement?: MenuProps['placement'] }) {
  return <Menu label="New exchange" items={items(onPick)} trigger={trigger} placement={placement} />;
}

/** The round "+" on a card or at the end of a row. */
export function PlusButton({ onPick, label, className }: { onPick: (kind: string) => void; label: string; className?: string }) {
  return (
    <AddMenu onPick={onPick} trigger={(p) => (
      <button type="button" className={`dlg-plus ${className ?? ''}`} aria-label={label} {...tipProps(label)} {...p}><Icon name="Plus" size="sm" /></button>
    )} />
  );
}

/** The pastel icon in front of an exchange. Click to change its kind. */
export function KindMark({ kind, onChange, children }: { kind: unknown; onChange: (kind: string) => void; children: ReactNode }) {
  const k = kindOf(kind);
  return (
    <Menu label="Kind of exchange" items={items(onChange, k.value)} trigger={(p) => (
      <button type="button" className="dlg-kind" data-hue={k.hue} aria-label={`${k.label}. Change kind`} {...p}>
        <Icon name={k.icon} size="sm" />{children}
      </button>
    )} />
  );
}
