// Text box with a list of suggestions; free text is always allowed.

import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { cx, matchScore } from '../lib/util.ts';
import { Popover } from '../ui/Popover.tsx';

export interface SuggestInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Enter, or a suggestion was picked. */
  onCommit: (value: string) => void;
  onBlur?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  suggestions: string[];
  placeholder?: string;
  label: string;
  autoFocus?: boolean;
  className?: string;
}

/** Input with a suggestion popover. Arrow keys choose, Enter commits the typed text or the chosen row. */
export function SuggestInput({ value, onChange, onCommit, onBlur, onKeyDown, suggestions, placeholder, label, autoFocus, className }: SuggestInputProps) {
  const [box, setBox] = useState<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Until the text is edited, show everything rather than only what matches the current value.
  const [typed, setTyped] = useState(false);
  const shown = suggestions.filter((s) => !typed || !value.trim() || (s !== value && matchScore(value, s) > 0)).slice(0, 14);
  const commit = (v: string) => { setOpen(false); setActive(-1); setTyped(false); onCommit(v); };
  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!shown.length) return;
      e.preventDefault();
      setOpen(true);
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % shown.length : (a <= 0 ? shown.length : a) - 1));
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      commit(open && active >= 0 && shown[active] ? shown[active] : value);
    } else onKeyDown?.(e);
  };
  return (
    <>
      <input
        ref={setBox} type="text" className={cx('ent-suggest', className)} value={value} placeholder={placeholder} aria-label={label} autoComplete="off" autoFocus={autoFocus}
        role="combobox" aria-expanded={open && shown.length > 0} size={Math.max(6, (value || placeholder || '').length)}
        onChange={(e) => { onChange(e.target.value); setTyped(true); setOpen(true); setActive(-1); }}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={keyDown}
        onBlur={() => { setOpen(false); setTyped(false); onBlur?.(); }}
      />
      <Popover open={open && shown.length > 0} onClose={() => setOpen(false)} anchor={box} className="ui-menu" label={`${label} suggestions`}>
        <div onMouseDown={(e) => e.preventDefault()}>
          {shown.map((s, i) => (
            <button key={s} type="button" tabIndex={-1} className="ent-option" data-active={i === active} onPointerMove={() => { if (i !== active) setActive(i); }} onClick={() => commit(s)}>{s}</button>
          ))}
        </div>
      </Popover>
    </>
  );
}
