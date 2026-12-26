// Rendered markdown with live [[id]] chips.

import { memo, useMemo } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { Entity } from '../../shared/types.ts';
import { extractMentions } from '../../shared/graph.ts';
import { plainText, renderMarkdown } from '../lib/markdown.ts';
import { openEntity } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { asString, cx } from '../lib/util.ts';

const find = (id: string): Entity | undefined => useBadger.getState().entities[id];

/** Re-render key: changes only when a mentioned entry is renamed, added or removed. */
function useMentionKey(text: string): string {
  const ids = useMemo(() => extractMentions(text), [text]);
  return useBadger((s) => ids.map((id) => asString(s.entities[id]?.name)).join('\u0001'));
}

/** Opens the entity when a mention chip inside rendered markdown is activated. */
export function onMentionActivate(e: MouseEvent | KeyboardEvent): boolean {
  if ('key' in e && e.key !== 'Enter' && e.key !== ' ') return false;
  const el = e.target instanceof Element ? e.target.closest('[data-entity]') : null;
  const id = el?.getAttribute('data-entity');
  if (!id) return false;
  e.preventDefault();
  e.stopPropagation();
  openEntity(id);
  return true;
}

/** Rendered markdown. inline = no paragraphs, for one-line text. */
export const Markdown = memo(function Markdown({ text, inline, className }: { text: unknown; inline?: boolean; className?: string }) {
  const source = asString(text);
  const key = useMentionKey(source);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the mentioned names
  const html = useMemo(() => renderMarkdown(source, find, inline), [source, inline, key]);
  const Tag = inline ? 'span' : 'div';
  return <Tag className={cx(inline ? 'md-inline' : 'md', className)} onClick={onMentionActivate} onKeyDown={onMentionActivate} dangerouslySetInnerHTML={{ __html: html }} />;
});

/** Text with markdown marks removed and mentions replaced by names; for cards, rows and tooltips. */
export function usePlainText(text: unknown): string {
  const source = asString(text);
  const key = useMentionKey(source);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the mentioned names
  return useMemo(() => plainText(source, find), [source, key]);
}
