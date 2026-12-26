// Plotbadger — turns entries into text another person or AI can use. Pure; runs in the CLI and the browser.

import type { CollectionKey, Entity, Project } from './types.ts';
import { BASE_KEYS, COLLECTIONS, COLLECTION_BY_KEY, MATURITY, RATIONALE_KINDS } from './schema.ts';
import type { FieldDef } from './schema.ts';
import { neighbourhood } from './graph.ts';
import { optionLabel } from './options.ts';
import type { BadgerIndex, RefEdge } from './graph.ts';
import { isEmptyValue, isRecord } from './validate.ts';

export interface EntityExportOptions {
  includeNotes?: boolean;
}

export interface ExportOptions extends EntityExportOptions {
  format?: 'markdown' | 'json';
  depth?: number;            // connected entries to append in condensed form: 0 none, 1 direct, 2…
  includeProject?: boolean;  // prepend premise, pillars, constraints as context
  now?: string;              // export date shown in the header (passed in so this stays pure)
}

/** Keys that only matter to the tool itself. */
const LAYOUT_KEYS = ['pos'];

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
const bulletText = (v: string, indent: string): string => v.replace(/\r?\n/g, `\n${indent}  `);
const statusLabel = (e: Entity): string => MATURITY.find((m) => m.value === e.status)?.label ?? text(e.status);

function refText(id: string, index: BadgerIndex): string {
  const e = index.byId.get(id);
  return e ? `${e.name} (\`${id}\`)` : `\`${id}\` (missing)`;
}

/** [[id]] → Name (`id`), [[id|label]] → label (`id`): readable outside the tool, still traceable. */
function expandMentions(value: string, index: BadgerIndex): string {
  return value.replace(/\[\[([a-z]+-[a-z0-9-]+)(?:\|([^\]]*))?\]\]/g, (_, id: string, label?: string) =>
    (label ? `${label} (\`${id}\`)` : refText(id, index)));
}

/** A field value on one line (used inside object rows and for short fields). */
function inlineValue(def: FieldDef, value: unknown, index: BadgerIndex): string {
  if (def.type === 'ref') return refText(text(value), index);
  if (def.type === 'refs' && Array.isArray(value)) return value.map((v) => refText(text(v), index)).join(', ');
  if (def.type === 'select') return optionLabel(def, value);
  if (def.type === 'bool') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.map(text).join(', ');
  return expandMentions(text(value), index);
}

function rowBullet(def: FieldDef, row: Record<string, unknown>, index: BadgerIndex): string {
  const parts = (def.fields ?? [])
    .filter((sub) => !isEmptyValue(row[sub.key]))
    .map((sub) => `${sub.label}: ${inlineValue(sub, row[sub.key], index)}`);
  const known = new Set((def.fields ?? []).map((f) => f.key));
  for (const [key, value] of Object.entries(row)) if (!known.has(key) && !isEmptyValue(value)) parts.push(`${key}: ${text(value)}`);
  return parts.map((p, i) => (i === 0 ? `- ${bulletText(p, '')}` : `  - ${bulletText(p, '  ')}`)).join('\n');
}

function fieldBlock(def: FieldDef, value: unknown, index: BadgerIndex): string {
  const label = `**${def.label}**`;
  if (def.type === 'objects' && Array.isArray(value)) {
    return `${label}\n\n${value.filter((r) => isRecord(r) && !isEmptyValue(r)).map((r) => rowBullet(def, r as Record<string, unknown>, index)).join('\n')}`;
  }
  if ((def.type === 'refs' || def.type === 'list') && Array.isArray(value)) {
    const items = value.map((v) => (def.type === 'refs' ? refText(text(v), index) : expandMentions(text(v), index)));
    return `${label}\n\n${items.map((v) => `- ${bulletText(v, '')}`).join('\n')}`;
  }
  const inline = inlineValue(def, value, index);
  return inline.includes('\n') ? `${label}\n\n${inline}` : `${label}: ${inline}`;
}

function rationaleBlock(e: Entity, index: BadgerIndex): string {
  const { seed, chain } = e.rationale!;
  const lines = (chain ?? []).filter((s) => text(s?.text)).map((s) => {
    const kind = RATIONALE_KINDS.find((k) => k.value === s.kind)?.label ?? s.kind;
    return `- **${kind}** ${bulletText(expandMentions(text(s.text), index), '')}`;
  });
  return ['**Reasoning**', seed?.trim() ? `Seed: ${expandMentions(seed.trim(), index)}` : '', lines.join('\n')].filter(Boolean).join('\n\n');
}

function connectionsBlock(e: Entity, index: BadgerIndex): string {
  const list = (edges: RefEdge[], otherEnd: 'to' | 'from'): string => [...new Set(edges.map((x) =>
    `- ${x.rel} → ${refText(x[otherEnd], index)}${x.note ? `: ${x.note}` : ''}`))].join('\n');
  const out = index.out.get(e.id) ?? [];
  const inn = index.in.get(e.id) ?? [];
  if (!out.length && !inn.length) return '';
  const parts = ['**Connections**'];
  if (out.length) parts.push(`Refers to:\n\n${list(out, 'to')}`);
  // In this list the verb belongs to the other entry: "features → Opening" = Opening features this one.
  if (inn.length) parts.push(`Referenced by:\n\n${list(inn, 'from')}`);
  return parts.join('\n\n');
}

export function entityToMarkdown(e: Entity, index: BadgerIndex, opts: EntityExportOptions = {}): string {
  const def = COLLECTION_BY_KEY[e.type];
  const meta = [`\`${e.id}\``, `Status: ${statusLabel(e)}`];
  if (e.branches?.length) meta.push(`Branches: ${e.branches.map((b) => refText(b, index)).join(', ')}`);
  if (e.tags?.length) meta.push(`Tags: ${e.tags.join(', ')}`);

  const blocks = [`## ${def.singular}: ${e.name}`, meta.join(' · ')];
  if (text(e.summary)) blocks.push(expandMentions(text(e.summary), index));
  for (const field of def.fields) if (!isEmptyValue(e[field.key])) blocks.push(fieldBlock(field, e[field.key], index));

  const known = new Set<string>([...BASE_KEYS, ...LAYOUT_KEYS, ...def.fields.map((f) => f.key)]);
  for (const [key, value] of Object.entries(e)) if (!known.has(key) && !isEmptyValue(value)) blocks.push(`**${key}**: ${text(value)}`);

  if (text(e.body)) blocks.push(`**${def.bodyLabel ?? 'Details'}**`, expandMentions(text(e.body), index));
  if (!isEmptyValue(e.rationale)) blocks.push(rationaleBlock(e, index));
  const connections = connectionsBlock(e, index);
  if (connections) blocks.push(connections);
  if (e.urls?.length) blocks.push(`**Web links**\n\n${e.urls.map((u) => `- ${u.title ? `${u.title}: ` : ''}${u.url}${u.note ? ` (${u.note})` : ''}`).join('\n')}`);
  if (e.images?.length) blocks.push(`**Images**\n\n${e.images.map((i) => `- ${i.src}${i.caption ? `: ${i.caption}` : ''}`).join('\n')}`);
  if (opts.includeNotes && e.notes?.length) {
    blocks.push(`**Notes**\n\n${e.notes.map((n) => `- ${n.kind ?? 'comment'} by ${n.author ?? 'unknown'}${n.resolved ? ' (resolved)' : ''}: ${bulletText(expandMentions(text(n.text), index), '')}`).join('\n')}`);
  }
  return `${blocks.join('\n\n')}\n`;
}

export function projectToMarkdown(project: Project): string {
  const blocks = [`## Project: ${project.title}`];
  if (project.tagline) blocks.push(`*${project.tagline.trim()}*`);
  const field = (label: string, value?: string): void => {
    const v = text(value);
    if (v) blocks.push(v.includes('\n') ? `**${label}**\n\n${v}` : `**${label}**: ${v}`);
  };
  field('Logline', project.logline);
  field('Premise', project.premise);
  field('Setting', project.setting);
  field('Tone', project.tone);
  field('Audience', project.audience);
  field('Year', project.year);
  const named = (label: string, rows?: { name: string; text: string }[]): void => {
    if (rows?.length) blocks.push(`**${label}**\n\n${rows.map((r) => `- **${text(r.name)}**${text(r.text) ? `: ${bulletText(text(r.text), '')}` : ''}`).join('\n')}`);
  };
  named('Creative pillars', project.pillars);
  named('Constraints', project.constraints);
  if (project.guidance?.length) blocks.push(`**Standing guidance**\n\n${project.guidance.map((g) => `- ${bulletText(text(g), '')}`).join('\n')}`);
  return `${blocks.join('\n\n')}\n`;
}

const orderOf = (v: unknown): number => (typeof v === 'number' ? v : Number.MAX_SAFE_INTEGER);

/** Reading order inside a collection: story order for acts and beats, date for events, else by name. */
function sortForReading(type: CollectionKey, list: Entity[], index: BadgerIndex): Entity[] {
  const key = (e: Entity): number[] => {
    if (type === 'acts') return [orderOf(e.order)];
    if (type === 'beats') return [orderOf(index.byId.get(text(e.act))?.order), orderOf(e.order)];
    if (type === 'events') return [orderOf(e.year), orderOf(e.sort)];
    return [];
  };
  return [...list].sort((a, b) => {
    const [ka, kb] = [key(a), key(b)];
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return a.name.localeCompare(b.name);
  });
}

function groupByCollection(ids: Iterable<string>, index: BadgerIndex): { type: CollectionKey; plural: string; list: Entity[] }[] {
  const wanted = new Set(ids);
  return COLLECTIONS
    .map((c) => ({ type: c.key, plural: c.plural, list: sortForReading(c.key, index.byType[c.key].filter((e) => wanted.has(e.id)), index) }))
    .filter((g) => g.list.length > 0);
}

/** Several entries as one document. Unknown ids are skipped. */
export function exportBundle(ids: string[], index: BadgerIndex, project: Project, opts: ExportOptions = {}): string {
  const included = new Set(ids.filter((id) => index.byId.has(id)));
  const connectedIds = new Set<string>();
  if (opts.depth && opts.depth > 0) {
    for (const id of included) for (const n of neighbourhood(id, opts.depth, index)) if (!included.has(n)) connectedIds.add(n);
  }
  const groups = groupByCollection(included, index);
  const connected = groupByCollection(connectedIds, index);

  if (opts.format === 'json') {
    const strip = (e: Entity): Entity => {
      if (opts.includeNotes) return e;
      const { notes: _notes, ...rest } = e;
      return rest as Entity;
    };
    return `${JSON.stringify({
      ...(opts.includeProject ? { project } : {}),
      entities: groups.flatMap((g) => g.list.map(strip)),
      connected: connected.flatMap((g) => g.list.map((e) => ({ id: e.id, type: e.type, name: e.name, status: e.status, summary: e.summary }))),
    }, null, 2)}\n`;
  }

  const counts = groups.map((g) => `${g.list.length} ${(g.list.length === 1 ? COLLECTION_BY_KEY[g.type].singular : g.plural).toLowerCase()}`).join(', ');
  const parts = [[
    `# ${project.title}: story planning export`,
    `${opts.now ? `Exported ${opts.now}. ` : ''}Contains ${counts || 'no entries'}${connectedIds.size ? `, plus ${connectedIds.size} connected ${connectedIds.size === 1 ? 'entry' : 'entries'} in short form` : ''}.`,
    'Codes in backticks are entry ids; they identify the same entry wherever it is mentioned.',
  ].join('\n\n') + '\n'];
  if (opts.includeProject) parts.push(projectToMarkdown(project));
  for (const g of groups) {
    parts.push(`# ${g.plural}\n`);
    for (const e of g.list) parts.push(entityToMarkdown(e, index, opts));
  }
  if (connected.length) {
    parts.push('# Connected entries (condensed)\n');
    for (const g of connected) {
      parts.push(`**${g.plural}**\n\n${g.list.map((e) => `- ${e.name} (\`${e.id}\`, ${statusLabel(e)})${text(e.summary) ? `: ${bulletText(expandMentions(text(e.summary), index), '')}` : ''}`).join('\n')}\n`);
    }
  }
  return parts.join('\n');
}
