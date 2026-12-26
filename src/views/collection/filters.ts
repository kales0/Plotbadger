// Filters of a list page: which properties can be filtered, and whether an entry passes. Pure.
// Filters combine with AND; several values inside one filter combine with OR.

import type { CollectionKey, Entity, Hue } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import type { CollectionDef, FieldDef } from '../../../shared/schema.ts';
import { optionsIn } from '../../../shared/options.ts';
import { asNumber, asRows, asString, asStrings, isAgent, isEmpty } from '../../lib/util.ts';
import { actOf, hasStoryOrder, statusOf } from './query.ts';
import type { Context } from './query.ts';
import { textOf } from './search.ts';

export type FilterOp = 'any' | 'none' | 'empty' | 'filled' | 'contains' | 'range' | 'within' | 'yes' | 'no';

export interface Filter {
  id: string;
  /** Property key: a schema field, or one of the general ones below. */
  key: string;
  op: FilterOp;
  values?: string[];
  text?: string;
  min?: number;
  max?: number;
  days?: number;
}

export type FilterKind = 'choice' | 'entries' | 'flag' | 'number' | 'text' | 'days';

export interface FilterProp {
  key: string;
  label: string;
  icon: string;
  kind: FilterKind;
  section: 'Entry' | 'Fields' | 'Changes';
  ops: FilterOp[];
  /** entries: which collections may be picked. */
  to?: CollectionKey[] | 'any';
  field?: FieldDef;
}

export interface FilterChoice { value: string; label: string; hue?: Hue }

const HAS_VALUE: FilterOp[] = ['empty', 'filled'];
const ICONS: Partial<Record<FieldDef['type'], string>> = {
  select: 'CircleDot', ref: 'Link2', refs: 'Link2', number: 'Hash', bool: 'Check', text: 'PenLine', longtext: 'FileText', list: 'ListChecks', objects: 'Rows3', tags: 'Tag',
};

function fieldProp(f: FieldDef): FilterProp {
  const base = { key: f.key, label: f.label, icon: ICONS[f.type] ?? 'Circle', section: 'Fields' as const, field: f };
  switch (f.type) {
    case 'select': return { ...base, kind: 'choice', ops: ['any', 'none', ...HAS_VALUE] };
    case 'ref': case 'refs': return { ...base, kind: 'entries', to: f.to ?? 'any', ops: ['any', 'none', ...HAS_VALUE] };
    case 'bool': return { ...base, kind: 'flag', ops: ['yes', 'no'] };
    case 'number': return { ...base, kind: 'number', ops: ['range', ...HAS_VALUE] };
    default: return { ...base, kind: 'text', ops: ['contains', ...HAS_VALUE] };
  }
}

const propCache = new Map<string, FilterProp[]>();

/** Everything this collection can be filtered by. */
export function filterProps(def: CollectionDef): FilterProp[] {
  let props = propCache.get(def.key);
  if (props) return props;
  const text = (key: string, label: string): FilterProp => ({ key, label, icon: 'FileText', kind: 'text', section: 'Entry', ops: ['contains', ...HAS_VALUE] });
  const flag = (key: string, label: string, icon: string, section: FilterProp['section'] = 'Entry'): FilterProp => ({ key, label, icon, kind: 'flag', section, ops: ['yes', 'no'] });
  props = [
    { key: 'status', label: 'Status', icon: 'CircleDot', kind: 'choice', section: 'Entry', ops: ['any', 'none'] },
    ...(def.key === 'branches' ? [] : [{ key: '@branch', label: 'Branch', icon: 'GitBranch', kind: 'choice' as const, section: 'Entry' as const, ops: ['any', 'none'] as FilterOp[] }]),
    { key: '@tag', label: 'Tag', icon: 'Tag', kind: 'choice', section: 'Entry', ops: ['any', 'none', ...HAS_VALUE] },
    ...(hasStoryOrder(def) ? [{ key: '@act', label: 'Act', icon: 'Columns3', kind: 'choice' as const, section: 'Entry' as const, ops: ['any', 'none', ...HAS_VALUE] as FilterOp[] }] : []),
    { key: '@linked', label: 'Connected to', icon: 'Waypoints', kind: 'entries', section: 'Entry', ops: ['any', 'none', ...HAS_VALUE], to: 'any' },
    text('summary', def.summaryLabel ?? 'Summary'),
    text('body', def.bodyLabel ?? 'Body'),
    flag('@image', 'Has an image', 'Image'),
    flag('@reasoning', 'Has reasoning', 'Route'),
    flag('@notes', 'Has open notes', 'MessageSquare'),
    ...def.fields.filter((f) => f.key !== 'color' && !(def.key === 'beats' && f.key === 'act')).map(fieldProp),
    flag('@review', 'Has an unreviewed change', 'Bot', 'Changes'),
    { key: '@changed', label: 'Changed in the last…', icon: 'History', kind: 'days', section: 'Changes', ops: ['within'] },
    { key: '@created', label: 'Created in the last…', icon: 'Clock', kind: 'days', section: 'Changes', ops: ['within'] },
    { key: '@by', label: 'Last changed by', icon: 'UserRound', kind: 'choice', section: 'Changes', ops: ['any'] },
  ];
  propCache.set(def.key, props);
  return props;
}

export const propOf = (def: CollectionDef, key: string): FilterProp | undefined => filterProps(def).find((p) => p.key === key);

/** The values a choice filter offers. '' stands for "no value" where that is a choice of its own. */
export function choicesFor(prop: FilterProp, c: Context): FilterChoice[] {
  switch (prop.key) {
    case 'status': return MATURITY.map(({ value, label, hue }) => ({ value, label, hue }));
    case '@branch': return [
      { value: '', label: 'Shared by all branches' },
      ...c.index.byType.branches.map((b) => ({ value: b.id, label: asString(b.name) || b.id, hue: (asString(b.color) || 'coral') as Hue })),
    ];
    case '@tag': {
      const tags = new Set(c.index.byType[c.def.key].flatMap((e) => asStrings(e.tags)));
      return [...tags].sort((a, b) => a.localeCompare(b)).map((t) => ({ value: t, label: t }));
    }
    case '@act': return c.story.acts.filter((a) => a.id).map((a) => ({ value: a.id, label: a.name }));
    case '@by': return [{ value: 'user', label: 'You', hue: 'lavender' }, { value: 'agent', label: 'An agent', hue: 'teal' }];
    default: return (prop.field ? optionsIn(prop.field, c.index) : []).map(({ value, label, hue }) => ({ value, label, hue }));
  }
}

/** A filter that does not say anything yet lets everything through and is dropped when its editor closes. */
export function isComplete(f: Filter): boolean {
  switch (f.op) {
    case 'any': case 'none': return !!f.values?.length;
    case 'contains': return !!f.text?.trim();
    case 'range': return f.min !== undefined || f.max !== undefined;
    case 'within': return !!f.days && f.days > 0;
    default: return true;
  }
}

export function newFilter(prop: FilterProp): Filter {
  const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  return { id, key: prop.key, op: prop.ops[0], ...(prop.kind === 'days' ? { days: 7 } : {}) };
}

// ───────────────────────── matching ─────────────────────────

const DAY = 86_400_000;
const within = (iso: unknown, days: number, now: number): boolean => { const t = Date.parse(asString(iso)); return Number.isFinite(t) && now - t <= days * DAY; };

function valuesOf(e: Entity, prop: FilterProp, c: Context): string[] {
  switch (prop.key) {
    case 'status': return [statusOf(e)];
    case '@branch': { const b = asStrings(e.branches); return b.length ? b : ['']; }
    case '@tag': return asStrings(e.tags);
    case '@act': { const act = actOf(e, c); return act ? [act] : []; }
    case '@by': return [isAgent(e.updatedBy) ? 'agent' : 'user'];
    case '@linked': return [
      ...(c.index.out.get(e.id) ?? []).filter((x) => x.field !== 'branches' && c.index.byId.has(x.to)).map((x) => x.to),
      ...(c.index.in.get(e.id) ?? []).map((x) => x.from),
    ];
    default: return asStrings(e[prop.key]).filter(Boolean);
  }
}

function flagOf(e: Entity, key: string, c: Context): boolean {
  switch (key) {
    case '@image': return asRows(e.images).some((x) => asString(x.src));
    case '@reasoning': return !isEmpty(e.rationale);
    case '@notes': return asRows(e.notes).some((n) => !n.resolved);
    case '@review': return !!c.review[e.id];
    default: return e[key] === true;
  }
}

function passes(e: Entity, f: Filter, prop: FilterProp, c: Context): boolean {
  switch (prop.kind) {
    case 'flag': return flagOf(e, prop.key, c) === (f.op === 'yes');
    case 'days': return within(prop.key === '@created' ? e.createdAt : e.updatedAt, f.days ?? 0, c.now);
    case 'number': {
      const n = asNumber(e[prop.key]);
      if (f.op === 'empty') return n === undefined;
      if (f.op === 'filled') return n !== undefined;
      return n !== undefined && (f.min === undefined || n >= f.min) && (f.max === undefined || n <= f.max);
    }
    case 'text': {
      if (f.op === 'empty') return isEmpty(e[prop.key]);
      if (f.op === 'filled') return !isEmpty(e[prop.key]);
      return textOf(e, prop.key, prop.field, c.index).toLowerCase().includes((f.text ?? '').trim().toLowerCase());
    }
    default: {
      const own = valuesOf(e, prop, c);
      if (f.op === 'empty') return own.length === 0;
      if (f.op === 'filled') return own.length > 0;
      const hit = own.some((v) => f.values?.includes(v));
      return f.op === 'none' ? !hit : hit;
    }
  }
}

export function applyFilters(list: Entity[], filters: Filter[], c: Context): Entity[] {
  const active = filters.filter(isComplete).flatMap((f) => { const prop = propOf(c.def, f.key); return prop ? [{ f, prop }] : []; });
  return active.length ? list.filter((e) => active.every(({ f, prop }) => passes(e, f, prop, c))) : list;
}

/** Fields a new entry needs so that it is not hidden by the filters in force. Only what a filter states outright. */
export function filterPreset(filters: Filter[], def: CollectionDef): Partial<Entity> {
  const preset: Partial<Entity> = {};
  for (const f of filters) {
    if (f.op !== 'any' || f.values?.length !== 1 || !f.values[0]) continue;
    const [v] = f.values;
    const type = def.fields.find((x) => x.key === f.key)?.type;
    if (f.key === 'status') preset.status = v as Entity['status'];
    else if (f.key === '@branch') preset.branches = [v];
    else if (f.key === '@tag') preset.tags = [v];
    else if (f.key === '@act') { if (def.key === 'beats') preset.act = v; }
    else if (type === 'select' || type === 'ref') preset[f.key] = v;
    else if (type === 'refs') preset[f.key] = [v];
  }
  return preset;
}

export const OP_LABELS: Record<FilterOp, string> = {
  any: 'is', none: 'is not', empty: 'is empty', filled: 'is not empty', contains: 'contains', range: 'is between', within: 'within', yes: 'Yes', no: 'No',
};

/** The value part of a filter's chip: "Seed or Solid", "is empty", "3 to 5". */
export function describeFilter(f: Filter, prop: FilterProp, c: Context): string {
  switch (f.op) {
    case 'any': case 'none': {
      const values = f.values ?? [];
      const choices = prop.kind === 'choice' ? choicesFor(prop, c) : [];
      const names = values.map((v) => choices.find((x) => x.value === v)?.label ?? (asString(c.index.byId.get(v)?.name) || v));
      const text = names.length > 3 ? `${names.slice(0, 2).join(', ')} or ${names.length - 2} more` : names.join(' or ');
      return `${f.op === 'none' ? 'not ' : ''}${text || '…'}`;
    }
    case 'contains': return f.text?.trim() ? `contains "${f.text.trim()}"` : '…';
    case 'range':
      if (f.min === undefined && f.max === undefined) return '…';
      return f.max === undefined ? `${f.min} or more` : f.min === undefined ? `${f.max} or less` : `${f.min} to ${f.max}`;
    case 'within': return f.days === 1 ? '1 day' : `${f.days ?? '…'} days`;
    case 'yes': return 'yes';
    case 'no': return 'no';
    default: return OP_LABELS[f.op];
  }
}

export function reviveFilters(saved: unknown, def: CollectionDef): Filter[] {
  return asRows<Partial<Filter>>(saved).flatMap((raw, i): Filter[] => {
    const prop = propOf(def, asString(raw.key));
    const op = prop?.ops.find((o) => o === raw.op);
    if (!prop || !op) return [];
    return [{
      id: asString(raw.id) || `f${i}`, key: prop.key, op,
      ...(Array.isArray(raw.values) ? { values: asStrings(raw.values) } : {}),
      ...(typeof raw.text === 'string' ? { text: raw.text } : {}),
      ...(typeof raw.min === 'number' ? { min: raw.min } : {}),
      ...(typeof raw.max === 'number' ? { max: raw.max } : {}),
      ...(typeof raw.days === 'number' ? { days: raw.days } : {}),
    }];
  });
}
