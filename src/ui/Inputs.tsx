// Form controls: Field, TextInput, TextArea, Select, OptionSelect, Toggle, SearchInput, SegmentedControl, Tabs.

import { createContext, useContext, useId, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import type { InputHTMLAttributes, KeyboardEvent, ReactNode, Ref, TextareaHTMLAttributes } from 'react';
import type { Hue } from '../../shared/types.ts';
import type { FieldOption } from '../../shared/schema.ts';
import { cx } from '../lib/util.ts';
import { Icon } from './Icon.tsx';
import { Chip } from './Chip.tsx';
import { Menu } from './Popover.tsx';
import type { MenuItem } from './Popover.tsx';

const FieldId = createContext<string | undefined>(undefined);
/** Id of the surrounding <Field>, so a control can be tied to its label. */
export const useFieldId = (): string | undefined => useContext(FieldId);

/** Label + help + control. Controls from this file pick up the label automatically. */
export function Field({ label, help, children, inline, className }: { label: ReactNode; help?: ReactNode; children: ReactNode; inline?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cx('ui-field', inline && 'is-inline', className)}>
      <label className="label" htmlFor={id}>{label}</label>
      <div className="ui-field-control"><FieldId.Provider value={id}>{children}</FieldId.Provider></div>
      {help && <p className="meta ui-field-help">{help}</p>}
    </div>
  );
}

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: string;
  onChange: (value: string) => void;
  /** Called on Enter. */
  onEnter?: () => void;
  /** bare = no box until hovered or focused. */
  bare?: boolean;
  ref?: Ref<HTMLInputElement>;
}

/** Single-line text box; onChange receives the string. */
export function TextInput({ value, onChange, onEnter, bare, className, onKeyDown, ...rest }: TextInputProps) {
  const fieldId = useFieldId();
  return (
    <input
      id={fieldId}
      type="text"
      autoComplete="off"
      className={cx('ui-input', bare && 'is-bare', className)}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.defaultPrevented) onEnter?.();
      }}
      {...rest}
    />
  );
}

export interface TextAreaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value'> {
  value: string;
  onChange: (value: string) => void;
  bare?: boolean;
  /** Minimum visible rows (default 2). */
  rows?: number;
  ref?: Ref<HTMLTextAreaElement>;
}

const NATIVE_GROW = typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');

/** Multi-line text box that grows with its content; onChange receives the string. */
export function TextArea({ value, onChange, bare, rows = 2, className, ref, ...rest }: TextAreaProps) {
  const fieldId = useFieldId();
  const el = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => el.current as HTMLTextAreaElement, []);
  useLayoutEffect(() => {
    const t = el.current;
    if (NATIVE_GROW || !t) return;
    const fit = () => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight + 2}px`; };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [value]);
  return (
    <textarea
      id={fieldId}
      ref={el}
      rows={rows}
      className={cx('ui-input ui-textarea', bare && 'is-bare', className)}
      style={rows > 1 ? { minHeight: `${(rows * 1.55 + 0.75).toFixed(2)}em` } : undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      {...rest}
    />
  );
}

export interface SelectOption { value: string; label: string; disabled?: boolean }

/** Native dropdown for plain choices. placeholder adds an empty first option. */
export function Select({ value, options, onChange, placeholder, size = 'md', label, className }: {
  value: string; options: SelectOption[]; onChange: (value: string) => void; placeholder?: string; size?: 'sm' | 'md'; label?: string; className?: string;
}) {
  const fieldId = useFieldId();
  return (
    <span className={cx('ui-select', `is-${size}`, className)}>
      <select id={fieldId} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {value && !options.some((x) => x.value === value) && <option value={value}>{value}</option>}
        {options.map((x) => <option key={x.value} value={x.value} disabled={x.disabled}>{x.label}</option>)}
      </select>
      <Icon name="ChevronDown" size="sm" />
    </span>
  );
}

export interface OptionSelectProps {
  value: string | undefined;
  options: FieldOption[];
  /** undefined = cleared. */
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  /** Offer "Clear" (default true). */
  clearable?: boolean;
  /** Name for screen readers. */
  label?: string;
  /** Accept text that is not among the options: adds a text box to the menu. Receives the trimmed text. */
  onCreate?: (text: string) => void;
  /** Placeholder of that text box, e.g. "New kind…". */
  createLabel?: string;
}

/** Dropdown whose value is shown as a pastel chip. Unknown values are kept and shown as they are. */
export function OptionSelect({ value, options, onChange, placeholder = 'Choose…', clearable = true, label, onCreate, createLabel = 'New…' }: OptionSelectProps) {
  const cur = options.find((x) => x.value === value);
  const items: MenuItem[] = options.map((x) => ({
    label: <Chip hue={x.hue ?? 'slate'}>{x.label}</Chip>, checked: x.value === value, onSelect: () => onChange(x.value),
  }));
  if (clearable && value) items.push('divider', { label: 'Clear', icon: 'X', onSelect: () => onChange(undefined) });
  return (
    <Menu
      items={items}
      label={label}
      create={onCreate && { label: createLabel, onCreate }}
      trigger={(p) => (
        <button type="button" className={cx('ui-optsel', !value && 'is-empty')} data-hue={cur?.hue ?? 'slate'} aria-label={label ? `${label}: ${cur?.label ?? value ?? 'not set'}` : undefined} {...p}>
          <span className="truncate">{cur?.label ?? value ?? placeholder}</span>
          <Icon name="ChevronDown" size="sm" />
        </button>
      )}
    />
  );
}

/** On/off switch with an optional text label. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (checked: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  const fieldId = useFieldId();
  return (
    <button type="button" id={fieldId} role="switch" aria-checked={checked} className="ui-toggle" disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="ui-toggle-track"><span className="ui-toggle-thumb" /></span>
      {label && <span>{label}</span>}
    </button>
  );
}

/** Search box with a clear button. */
export function SearchInput({ value, onChange, placeholder = 'Search…', autoFocus, className, onKeyDown, ref }: {
  value: string; onChange: (value: string) => void; placeholder?: string; autoFocus?: boolean; className?: string;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void; ref?: Ref<HTMLInputElement>;
}) {
  return (
    <span className={cx('ui-search', className)}>
      <Icon name="Search" />
      <input ref={ref} type="text" autoComplete="off" spellCheck={false} aria-label={placeholder} placeholder={placeholder} value={value} autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
      {value && <button type="button" className="ui-search-x" aria-label="Clear search" onClick={() => onChange('')}><Icon name="X" size="sm" /></button>}
    </span>
  );
}

export interface Choice<T extends string> { value: T; label: ReactNode; icon?: string; hue?: Hue; count?: number; title?: string }

/** The left and right arrow keys choose the previous or next option. The options are the children of the element, in order. */
export function arrowSelect<T extends string>(e: KeyboardEvent, options: Choice<T>[], value: T, onChange: (v: T) => void) {
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!step) return;
  e.preventDefault();
  const next = (options.findIndex((x) => x.value === value) + step + options.length) % options.length;
  onChange(options[next].value);
  (e.currentTarget.children[next] as HTMLElement | undefined)?.focus();
}

/** A few mutually exclusive choices in one control. iconOnly hides the labels visually. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, iconOnly }: {
  options: Choice<T>[]; value: T; onChange: (value: T) => void; label?: string; iconOnly?: boolean;
}) {
  return (
    <div className="ui-segmented" role="radiogroup" aria-label={label} onKeyDown={(e) => arrowSelect(e, options, value, onChange)}>
      {options.map((x) => (
        <button key={x.value} type="button" role="radio" aria-checked={x.value === value} tabIndex={x.value === value ? 0 : -1}
          title={x.title ?? (iconOnly && typeof x.label === 'string' ? x.label : undefined)} aria-label={iconOnly && typeof x.label === 'string' ? x.label : undefined}
          onClick={() => onChange(x.value)}>
          {x.icon && <Icon name={x.icon} size="md" />}
          {!(iconOnly && x.icon) && <span>{x.label}</span>}
        </button>
      ))}
    </div>
  );
}

/** Underlined tabs for switching panels. */
export function Tabs<T extends string>({ options, value, onChange, label }: { options: Choice<T>[]; value: T; onChange: (value: T) => void; label?: string }) {
  return (
    <div className="ui-tabs" role="tablist" aria-label={label} onKeyDown={(e) => arrowSelect(e, options, value, onChange)}>
      {options.map((x) => (
        <button key={x.value} type="button" role="tab" aria-selected={x.value === value} tabIndex={x.value === value ? 0 : -1} onClick={() => onChange(x.value)}>
          {x.icon && <Icon name={x.icon} size="md" />}
          <span>{x.label}</span>
          {x.count !== undefined && <span className="ui-badge" data-hue={x.hue}>{x.count}</span>}
        </button>
      ))}
    </div>
  );
}
