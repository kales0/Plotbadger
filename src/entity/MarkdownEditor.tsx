// Click-to-edit text: rendered while you read, a plain comfortable textarea while you write. Autosaves.

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { SaveResult } from '../lib/drafts.ts';
import { useDraft } from '../lib/drafts.ts';
import { asString, cx } from '../lib/util.ts';
import { useFieldId } from '../ui/Inputs.tsx';
import { Markdown } from './Markdown.tsx';
import { MentionTextArea } from './MentionTextArea.tsx';

/** Shown under a control when someone else changed the value mid-edit, or a save failed. */
export function DraftNotice({ draft }: { draft: { conflict: boolean; failed: boolean; keepMine: () => void; takeTheirs: () => void } }) {
  if (draft.conflict) {
    return (
      <p className="meta ent-notice" role="status">
        Changed elsewhere while you were typing.
        {/* Keep focus where it is: a blur would otherwise close the editor before the click lands. */}
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={draft.keepMine}>Keep mine</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={draft.takeTheirs}>Use theirs</button>
      </p>
    );
  }
  if (draft.failed) {
    return (
      <p className="meta ent-notice is-error" role="status">
        Not saved. Your text is still here.
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={draft.keepMine}>Try again</button>
      </p>
    );
  }
  return null;
}

export interface MarkdownEditorProps {
  value: unknown;
  /** Called with the new text after a pause in typing and on blur. Return the save promise so failures are caught. */
  onChange: (text: string) => SaveResult;
  /** One line: no paragraphs, Enter finishes. */
  singleLine?: boolean;
  placeholder?: string;
  /** Start in writing mode. */
  autoFocus?: boolean;
  /** Ctrl+Enter (or Enter when singleLine), after saving. */
  onSubmit?: () => void;
  /** Backspace in an empty editor. */
  onDeleteEmpty?: () => void;
  onEditingChange?: (editing: boolean) => void;
  /** Extra class for both modes, e.g. a text style. */
  className?: string;
  label?: string;
}

/** Text editor with [[ mentions, a rendered preview when not focused, and debounced autosave. */
export function MarkdownEditor({ value, onChange, singleLine, placeholder = 'Write…', autoFocus = false, onSubmit, onDeleteEmpty, onEditingChange, className, label }: MarkdownEditorProps) {
  const draft = useDraft(asString(value), onChange);
  const [editing, setEditing] = useState(autoFocus);
  const fieldId = useFieldId();
  const preview = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (!editing && refocus.current) { refocus.current = false; preview.current?.focus({ preventScroll: true }); }
  }, [editing]);

  const mode = (on: boolean) => { setEditing(on); onEditingChange?.(on); };
  const stop = () => { draft.flush(); mode(false); };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); refocus.current = true; stop(); }
    else if (e.key === 'Enter' && (singleLine || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      draft.flush();
      if (onSubmit) onSubmit();
      else { refocus.current = true; mode(false); }
    } else if (e.key === 'Backspace' && draft.value === '' && onDeleteEmpty) { e.preventDefault(); draft.flush(); onDeleteEmpty(); }
  };

  const startFromClick = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest('a, [data-entity]')) return;
    if (window.getSelection()?.isCollapsed === false) return; // selecting text to copy, not editing
    mode(true);
  };

  return (
    <div className={cx('ent-text', singleLine && 'is-single')}>
      {editing ? (
        <MentionTextArea bare autoFocus value={draft.value} onChange={draft.set} onBlur={stop} onKeyDown={onKeyDown} singleLine={singleLine} placeholder={placeholder} className={className} label={label} />
      ) : (
        <div
          ref={preview} id={fieldId} className={cx('ent-preview', !draft.value && 'is-empty', className)} role="textbox" aria-readonly aria-label={label} tabIndex={0}
          onClick={startFromClick}
          onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); mode(true); } }}
        >
          {draft.value ? <Markdown text={draft.value} inline={singleLine} /> : placeholder}
        </div>
      )}
      <DraftNotice draft={draft} />
    </div>
  );
}
