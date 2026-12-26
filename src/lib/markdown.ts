// Markdown -> safe HTML, with [[id]] and [[id|label]] turned into entity chips.
// Use the <Markdown> component from src/entity rather than calling this directly.

import { Marked } from 'marked';
import type { TokenizerAndRendererExtension } from 'marked';
import DOMPurify from 'dompurify';
import { COLLECTION_BY_KEY, collectionOfId } from '../../shared/schema.ts';
import type { Entity } from '../../shared/types.ts';
import { mediaUrl } from './store.ts';
import { asString } from './util.ts';

type Lookup = (id: string) => Entity | undefined;

const escapeHtml = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Rendering is synchronous, so the lookup for the current call can live in a module variable.
let lookup: Lookup = () => undefined;

function mentionHtml(id: string, label?: string): string {
  const e = lookup(id);
  const def = e ? COLLECTION_BY_KEY[e.type] : collectionOfId(id);
  const text = escapeHtml(label?.trim() || asString(e?.name) || id);
  if (!e) return `<span class="mention is-broken" data-broken="${escapeHtml(id)}" title="No entry with the id ${escapeHtml(id)}">${text}</span>`;
  return `<a class="mention" role="button" tabindex="0" data-entity="${escapeHtml(id)}" data-hue="${def?.hue ?? 'slate'}" title="${escapeHtml(`${def?.singular ?? ''} · ${asString(e.name)}`)}">${text}</a>`;
}

const mention: TokenizerAndRendererExtension = {
  name: 'mention',
  level: 'inline',
  start: (src) => { const i = src.indexOf('[['); return i < 0 ? undefined : i; },
  tokenizer(src) {
    const m = /^\[\[([a-z]+-[a-z0-9-]+)(?:\|([^\]]*))?\]\]/.exec(src);
    return m ? { type: 'mention', raw: m[0], id: m[1], label: m[2] } : undefined;
  },
  renderer: (token) => mentionHtml(String(token.id), token.label as string | undefined),
};

const marked = new Marked({
  gfm: true,
  breaks: true,
  extensions: [mention],
  renderer: {
    link({ href, title, tokens }) {
      const t = title ? ` title="${escapeHtml(title)}"` : '';
      return `<a href="${escapeHtml(href)}"${t} target="_blank" rel="noopener noreferrer">${this.parser.parseInline(tokens)}</a>`;
    },
    image({ href, title, text }) {
      return `<img src="${escapeHtml(mediaUrl(href))}" alt="${escapeHtml(text)}"${title ? ` title="${escapeHtml(title)}"` : ''} loading="lazy">`;
    },
  },
});

const CLEAN = { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'form', 'input', 'button', 'iframe'], FORBID_ATTR: ['style'] };

const NUMBERED = /^ {0,3}(\d{1,9})([.)])[ \t]+\S/;

/**
 * A line such as "1920. A harbour town…" is a sentence that starts with a number, not a one-item list numbered 1920.
 * A numbered line is left as a list only if it starts at 1 or has another numbered line next to it.
 */
function keepLoneNumbers(text: string): string {
  const lines = text.split('\n');
  const near = (from: number, step: number): boolean => {
    for (let i = from + step; i >= 0 && i < lines.length; i += step) if (lines[i].trim()) return NUMBERED.test(lines[i]);
    return false;
  };
  let code = false;
  return lines.map((line, i) => {
    if (/^ {0,3}(```|~~~)/.test(line)) code = !code;
    const found = code ? null : NUMBERED.exec(line);
    if (!found || found[1] === '1' || near(i, -1) || near(i, 1)) return line;
    return line.replace(/^( {0,3}\d{1,9})([.)])/, '$1\\$2');
  }).join('\n');
}

export function renderMarkdown(text: string, find: Lookup, inline = false): string {
  lookup = find;
  try {
    const html = (inline ? marked.parseInline(text) : marked.parse(keepLoneNumbers(text))) as string;
    return DOMPurify.sanitize(html, CLEAN);
  } catch {
    return escapeHtml(text);
  }
}

const MENTION = /\[\[([a-z]+-[a-z0-9-]+)(?:\|([^\]]*))?\]\]/g;

/** One line of plain text for cards and rows: mentions become names, markdown marks are dropped. */
export function plainText(text: unknown, find: Lookup): string {
  return asString(text)
    .replace(MENTION, (_, id: string, label?: string) => label?.trim() || asString(find(id)?.name) || id)
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
