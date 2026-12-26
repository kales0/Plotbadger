// Moving between click-to-edit texts with the keyboard. A cell is any element with data-cell around a
// MarkdownEditor; opening one puts the caret in it, whether it is showing its preview or its editor.

import { useEffect } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

export function openCell(cell: Element | null | undefined): boolean {
  const box = cell?.querySelector('textarea');
  if (box) {
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
    return true;
  }
  const preview = cell?.querySelector<HTMLElement>('.ent-preview');
  if (!preview) return false;
  window.getSelection()?.removeAllRanges(); // a leftover selection would make the click mean "copy"
  preview.scrollIntoView({ block: 'nearest' });
  preview.click();
  return true;
}

/** Up at the start of a text goes to the previous cell, Down at the end to the next one. */
export function arrowToCell(e: KeyboardEvent, box: HTMLElement | null): boolean {
  const t = e.target;
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step || !box || e.defaultPrevented || !(t instanceof HTMLTextAreaElement) || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return false;
  if (t.selectionStart !== t.selectionEnd || t.selectionStart !== (step < 0 ? 0 : t.value.length)) return false;
  const cells = [...box.querySelectorAll('[data-cell]')];
  const next = cells[cells.indexOf(t.closest('[data-cell]') as Element) + step];
  if (!next || !openCell(next)) return false;
  e.preventDefault();
  return true;
}

/** Opens the first cell of a row (data-cells="<row>") as soon as it is on the page. */
export function useWantedCell(box: RefObject<HTMLElement | null>, want: string | null, done: () => void): void {
  useEffect(() => {
    if (!want) return;
    const row = box.current?.querySelector(`[data-cells="${CSS.escape(want)}"]`);
    if (row && openCell(row.querySelector('[data-cell]'))) done();
  });
}
