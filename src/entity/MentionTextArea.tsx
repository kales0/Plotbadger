// Textarea with [[ autocomplete. The base of every text control in the entity UI.

import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, Ref } from 'react';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { useIndex } from '../lib/store.ts';
import { asString } from '../lib/util.ts';
import { IconTile } from '../ui/Chip.tsx';
import { TextArea } from '../ui/Inputs.tsx';
import { Popover } from '../ui/Popover.tsx';
import type { Anchor } from '../ui/Popover.tsx';
import { searchEntities } from './EntityPicker.tsx';

const COPIED = [
  'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth',
  'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontFeatureSettings', 'letterSpacing', 'lineHeight', 'textIndent', 'tabSize',
] as const;

/** Screen position of a character, measured with a hidden copy of the textarea. */
function caretAnchor(el: HTMLTextAreaElement, pos: number): Anchor {
  const style = getComputedStyle(el);
  const mirror = document.createElement('div');
  for (const k of COPIED) mirror.style[k] = style[k];
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', borderStyle: 'solid', top: '0', left: '0' });
  mirror.textContent = el.value.slice(0, pos);
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  mirror.append(mark);
  document.body.append(mirror);
  const offset = { top: mark.offsetTop, left: mark.offsetLeft, height: mark.offsetHeight };
  mirror.remove();
  return {
    getBoundingClientRect: () => {
      const box = el.getBoundingClientRect();
      const top = box.top + offset.top - el.scrollTop;
      const left = box.left + offset.left;
      return { top, left, right: left, bottom: top + offset.height, width: 0, height: offset.height };
    },
  };
}

export interface MentionTextAreaProps {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Enter does not add a line break. */
  singleLine?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  bare?: boolean;
  rows?: number;
  className?: string;
  label?: string;
  ref?: Ref<HTMLTextAreaElement>;
}

/** Auto-growing textarea; typing [[ searches entities and inserts [[id]]. No autosave of its own. */
export function MentionTextArea({ value, onChange, onBlur, onKeyDown, singleLine, placeholder, autoFocus, bare, rows, className, label, ref }: MentionTextAreaProps) {
  const el = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => el.current as HTMLTextAreaElement, []);
  const index = useIndex();
  const [menu, setMenu] = useState<{ start: number; query: string; anchor: Anchor } | null>(null);
  const [active, setActive] = useState(0);
  const caret = useRef<number | null>(null);
  const results = useMemo(() => (menu ? searchEntities(menu.query, 'any', index.byType, 8) : []), [menu, index]);

  useLayoutEffect(() => {
    if (caret.current === null || !el.current) return;
    el.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  useLayoutEffect(() => {
    if (!autoFocus || !el.current) return;
    el.current.focus({ preventScroll: true });
    el.current.setSelectionRange(el.current.value.length, el.current.value.length);
    // Only on mount: autoFocus means "start here".
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const detect = () => {
    const t = el.current;
    if (!t) return;
    const before = t.value.slice(0, t.selectionStart);
    const m = /\[\[([^[\]\n|]{0,40})$/.exec(before);
    if (!m) { if (menu) setMenu(null); return; }
    const start = m.index;
    setActive(0);
    setMenu({ start, query: m[1], anchor: menu && menu.start === start ? menu.anchor : caretAnchor(t, start) });
  };

  const insert = (id: string) => {
    const t = el.current;
    if (!t || !menu) return;
    const after = t.value.slice(t.selectionStart).replace(/^\]\]/, '');
    const token = `[[${id}]]`;
    caret.current = menu.start + token.length;
    setMenu(null);
    onChange(t.value.slice(0, menu.start) + token + after);
    t.focus();
  };

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu && e.key === 'Escape') { e.preventDefault(); setMenu(null); return; }
    if (menu && results.length) {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (step) { e.preventDefault(); setActive((active + step + results.length) % results.length); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); insert(results[active].id); return; }
    }
    onKeyDown?.(e);
    if (singleLine && e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault();
  };

  return (
    <>
      <TextArea
        ref={el} value={value} bare={bare} rows={rows ?? (singleLine || bare ? 1 : 2)} className={className} placeholder={placeholder} aria-label={label}
        onChange={(v) => { onChange(singleLine ? v.replace(/\s*\n\s*/g, ' ') : v); detect(); }}
        onKeyDown={keyDown}
        onClick={() => { if (menu) detect(); }}
        onBlur={() => { setMenu(null); onBlur?.(); }}
      />
      <Popover open={!!menu} onClose={() => setMenu(null)} anchor={menu?.anchor ?? null} width="19rem" className="ent-mentions" label="Mention an entry">
        {/* Pointer down must not blur the textarea, or the insertion point is lost. */}
        <div role="listbox" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
          {results.map((e, i) => {
            const def = COLLECTION_BY_KEY[e.type];
            return (
              <button key={e.id} type="button" role="option" aria-selected={i === active} data-active={i === active} tabIndex={-1} className="ent-option"
                onPointerMove={() => { if (i !== active) setActive(i); }} onClick={() => insert(e.id)}>
                <IconTile icon={def?.icon ?? 'Circle'} hue={def?.hue} size="sm" />
                <span className="truncate grow">{asString(e.name) || e.id}</span>
                <span className="meta">{def?.singular}</span>
              </button>
            );
          })}
          {results.length === 0 && <p className="meta ent-picker-none">No entry matches "{menu?.query}".</p>}
        </div>
      </Popover>
    </>
  );
}
