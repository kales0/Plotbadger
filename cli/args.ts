// Command-line parsing for `badger`: flags, and the key=value language of `new` and `set`.

import type { Entity } from '../shared/types.ts';
import { BASE_KEYS, COLLECTIONS } from '../shared/schema.ts';
import type { CollectionDef, FieldDef, FieldType } from '../shared/schema.ts';
import { isRecord } from '../shared/validate.ts';
import { stableStringify } from '../server/fsutil.ts';

/** A mistake in how the command was typed. Printed with a pointer to the help. */
export class UsageError extends Error {}

const VALUE_FLAGS = new Set(['project', 'as', 'task', 'port', 'projects-dir', 'slug', 'branch', 'name', 'file', 'note', 'kind', 'caption', 'depth', 'format', 'out', 'by', 'since', 'limit']);
const SWITCHES = new Set(['open', 'json', 'md', 'stdin', 'all', 'help', 'notes', 'context', 'force', 'dry-run', 'no-request', 'write', 'main']);
const SHORT: Record<string, string> = { '-p': '--project', '-h': '--help' };

export interface Args {
  positional: string[];
  value(flag: string): string | undefined;
  has(flag: string): boolean;
}

export function parseArgv(argv: string[]): Args {
  const positional: string[] = [];
  const values = new Map<string, string>();
  const switches = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const token = SHORT[argv[i]] ?? argv[i];
    if (token === '--') { positional.push(...argv.slice(i + 1)); break; }
    // Text such as "-- she paused" or "-5" is content, not a flag.
    const m = /^--([a-z][a-z-]*)(?:=([\s\S]*))?$/.exec(token);
    if (!m) { positional.push(token); continue; }
    const [, flag, inline] = m;
    if (SWITCHES.has(flag) && inline === undefined) switches.add(flag);
    else if (VALUE_FLAGS.has(flag)) {
      const value = inline ?? argv[++i];
      if (value === undefined) throw new UsageError(`--${flag} needs a value`);
      values.set(flag, value);
    } else throw new UsageError(`Unknown option "${token}"`);
  }
  return { positional, value: (flag) => values.get(flag), has: (flag) => switches.has(flag) };
}

/** Accepts the collection key, its singular or plural name, or its id prefix. */
export function resolveCollection(word: string | undefined): CollectionDef {
  const w = (word ?? '').toLowerCase();
  const def = COLLECTIONS.find((c) => [c.key, c.prefix, c.singular.toLowerCase(), c.plural.toLowerCase()].includes(w));
  if (!def) throw new UsageError(`${word ? `Unknown collection "${word}"` : 'Which collection?'} Use one of: ${COLLECTIONS.map((c) => c.key).join(', ')}`);
  return def;
}

const BASE_TYPES: Record<string, FieldType> = {
  name: 'text', summary: 'longtext', body: 'longtext', status: 'select', tags: 'tags', branches: 'refs', links: 'objects', images: 'objects', urls: 'objects', notes: 'objects',
};

function fieldFor(def: CollectionDef, key: string): Pick<FieldDef, 'type' | 'fields'> | undefined {
  if (BASE_TYPES[key]) return { type: BASE_TYPES[key] };
  return def.fields.find((f) => f.key === key);
}

export function isKnownKey(def: CollectionDef, key: string): boolean {
  return (BASE_KEYS as readonly string[]).includes(key) || def.fields.some((f) => f.key === key) || (def.key === 'beats' && key === 'pos');
}

function parseLoose(text: string): unknown {
  try { return JSON.parse(text); } catch { return text; }
}

/** JSON when it parses, else text, adjusted to the field: text stays text ("1984"), lists accept a bare item or id,id. */
function parseValue(def: CollectionDef, key: string, text: string): unknown {
  const parsed = parseLoose(text);
  const type = fieldFor(def, key)?.type;
  if (parsed === null) return null;
  if (type === 'text' || type === 'longtext' || type === 'select' || type === 'ref') return typeof parsed === 'string' ? parsed : text;
  if (type === 'refs' || type === 'tags' || type === 'list') {
    if (Array.isArray(parsed)) return parsed;
    const item = typeof parsed === 'string' ? parsed : text;
    return (type === 'list' ? [item] : item.split(',')).map((x) => x.trim()).filter(Boolean);
  }
  return parsed;
}

type Assignment = { key: string; op: '=' | '+=' | '-='; text: string };

export function parseAssignments(tokens: string[]): Assignment[] {
  return tokens.map((token) => {
    const m = /^([A-Za-z_][\w-]*?)(\+=|-=|=)([\s\S]*)$/.exec(token);
    if (!m) throw new UsageError(`Expected key=value, got "${token}". Quote the whole pair if the value has spaces: "summary=Two words"`);
    return { key: m[1], op: m[2] as Assignment['op'], text: m[3] };
  });
}

/** Does a list element match what the user typed after "-="? Rows match on their reference, id or label. */
function matches(element: unknown, wanted: unknown): boolean {
  if (stableStringify(element) === stableStringify(wanted)) return true;
  return isRecord(element) && typeof wanted === 'string' && ['to', 'id', 'name', 'label', 'src', 'url', 'action'].some((k) => element[k] === wanted);
}

/** Turns key=value, key+=value and key-=value into a patch against the entity's current content. */
export function assignmentsToPatch(assignments: Assignment[], def: CollectionDef, current: Partial<Entity>): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const { key, op, text } of assignments) {
    if (key === '__proto__') throw new UsageError('"__proto__" is not a field');
    const value = parseValue(def, key, text);
    if (op === '=') { patch[key] = value; continue; }

    const existing = key in patch ? patch[key] : current[key];
    if (existing != null && !Array.isArray(existing)) throw new UsageError(`"${key}" is not a list, so ${op} does not apply. Use ${key}=value`);
    const field = fieldFor(def, key);
    if (field && !['refs', 'tags', 'list', 'objects'].includes(field.type)) throw new UsageError(`"${key}" is not a list, so ${op} does not apply. Use ${key}=value`);
    const list: unknown[] = existing ?? [];
    const items = Array.isArray(value) ? value : [value];
    if (op === '+=') {
      // next+=beat-x is short for next+={"to":"beat-x"}
      const takesRef = field?.fields?.some((f) => f.key === 'to');
      const rows = items.map((x) => (takesRef && typeof x === 'string' ? { to: x } : x));
      patch[key] = [...list, ...rows.filter((x) => !list.some((y) => stableStringify(x) === stableStringify(y)))];
    } else {
      const missing = items.filter((x) => !list.some((y) => matches(y, x)));
      if (missing.length) throw new UsageError(`"${key}" does not contain ${missing.map((x) => JSON.stringify(x)).join(', ')}`);
      patch[key] = list.filter((y) => !items.some((x) => matches(y, x)));
    }
  }
  return patch;
}
