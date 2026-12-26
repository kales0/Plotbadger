// An entry, or a change to one, written out to be read: sentences with chips in them, and the text itself.

import { memo, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Entity, Hue, ImageRef } from '../../../shared/types.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { DiffText, EntityChip, Markdown } from '../../entity/index.ts';
import { useGlobalPref } from '../../lib/prefs.ts';
import { mediaUrl, useBadger } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, plural, sameJson } from '../../lib/util.ts';
import { Chip, Icon, openLightbox, SegmentedControl } from '../../ui/index.ts';
import { blank, changedParts, diffList, filledParts, withNames } from './fields.ts';
import type { EntryType, Part, Step } from './fields.ts';
import './ChangeView.css';

/** The activity feed takes it from here. */
export { Slide } from '../../entity/index.ts';

const find = (id: string): Entity | undefined => useBadger.getState().entities[id];

// ───────────── values ─────────────

function Images({ value }: { value: unknown }) {
  const images = asRows<ImageRef>(value).filter((x) => asString(x.src));
  return (
    <span className="rvc-images">
      {images.map((x, i) => (
        <button key={i} type="button" className="rvc-image" aria-label={`View ${asString(x.caption) || 'image'}`} onClick={() => openLightbox(images, i)}>
          <img src={mediaUrl(asString(x.src))} alt={asString(x.caption)} loading="lazy" />
        </button>
      ))}
    </span>
  );
}

const SHORT: FieldDef['type'][] = ['text', 'select', 'ref', 'number', 'bool'];
const isShort = (d: FieldDef): boolean => SHORT.includes(d.type);

/** One record of a list: its short values on a line, its longer text underneath. */
function RowText({ def, row }: { def: FieldDef; row: Record<string, unknown> }) {
  const fields = def.fields ?? [];
  const known = new Set(fields.map((f) => f.key));
  const shown = [
    ...fields,
    ...Object.keys(row).filter((k) => !known.has(k)).map((k): FieldDef => ({ key: k, label: k, type: 'longtext' })),
  ].filter((f) => !blank(row[f.key]) && !(f.type === 'bool' && row[f.key] !== true));
  const head = shown.filter(isShort);
  const rest = shown.filter((f) => !isShort(f));
  return (
    <div className="rvc-row">
      {head.length > 0 && (
        <div className="rvc-line">
          {head.map((f, i) => (f.type === 'bool'
            ? <Chip key={f.key} outline>{f.label}</Chip>
            : <span key={f.key} className={cx('rvc-bit', i === 0 && f.type === 'text' && 'strong')}>{i > 0 && f.type !== 'select' && <span className="rvc-key">{f.label}</span>}<Value def={f} value={row[f.key]} /></span>))}
        </div>
      )}
      {rest.map((f) => (
        <div key={f.key} className={cx(f.type !== 'longtext' && 'rvc-line')}>
          {(f.type !== 'longtext' || rest.length > 1) && <span className="rvc-key">{f.label}</span>}
          <Value def={f} value={row[f.key]} />
        </div>
      ))}
    </div>
  );
}

const loose = (v: unknown): string => (typeof v === 'object' && v !== null ? JSON.stringify(v, null, 1) : asString(v));

/** Any value, read-only, as it should be read. */
export function Value({ def, value }: { def: FieldDef; value: unknown }): ReactNode {
  if (blank(value)) return <span className="faint">nothing</span>;
  if (def.key === 'images') return <Images value={value} />;
  switch (def.type) {
    case 'select': {
      const option = def.options?.find((o) => o.value === value);
      return <Chip hue={option?.hue ?? (def.key === 'color' ? (asString(value) as Hue) : 'slate')}>{option?.label ?? loose(value)}</Chip>;
    }
    case 'bool': return value === true ? 'yes' : 'no';
    case 'number': return <span className="strong">{loose(value)}</span>;
    case 'ref': return typeof value === 'string' ? <EntityChip id={value} /> : <span className="mono">{loose(value)}</span>;
    case 'refs': return <>{asStrings(value).map((id, i) => <EntityChip key={`${id}${i}`} id={id} />)}</>;
    case 'tags': return <>{asStrings(value).map((t, i) => <Chip key={`${t}${i}`} outline>{t}</Chip>)}</>;
    case 'list': return <ul className="rvc-list">{asStrings(value).map((x, i) => <li key={i}><Markdown text={x} inline /></li>)}</ul>;
    case 'objects': return Array.isArray(value)
      ? <div className="rvc-rows">{asRows(value).map((row, i) => <RowText key={i} def={def} row={row} />)}</div>
      : <span className="mono rvc-raw">{loose(value)}</span>;
    case 'text': return typeof value === 'object' ? <span className="mono rvc-raw">{loose(value)}</span> : <Markdown text={value} inline />;
    default: return typeof value === 'object' ? <span className="mono rvc-raw">{loose(value)}</span> : <Markdown text={value} />;
  }
}

/** Values that sit in the sentence rather than under it. */
const inSentence = (d: FieldDef): boolean => d.key !== 'images' && (isShort(d) || d.type === 'refs' || d.type === 'tags');

// ───────────── the whole entry ─────────────

/** Everything an entry says, as a page to read. For versions that are not on disk any more. */
export const EntryText = memo(function EntryText({ entity, type }: { entity: Entity; type: EntryType }) {
  const parts = useMemo(() => filledParts(type, entity), [entity, type]);
  if (!parts.length) return <p className="faint">Only a name so far.</p>;
  return (
    <div className="rvc">
      {parts.map((p) => {
        const value = p.read(entity);
        if (p.key === 'summary' || p.key === 'images') return <div key={p.key} className={cx(p.key === 'summary' && 'rvc-lead')}><Value def={p.def} value={value} /></div>;
        return (
          <div key={p.key} className={cx(inSentence(p.def) && 'rvc-line')}>
            <span className="rvc-key">{p.def.label}</span><Value def={p.def} value={value} />
          </div>
        );
      })}
    </div>
  );
});

// ───────────── changes ─────────────

const MARKS = {
  add: { icon: 'Plus', hue: 'mint', label: 'Added' },
  del: { icon: 'Minus', hue: 'coral', label: 'Removed' },
  edit: { icon: 'Pencil', hue: 'sky', label: 'Changed' },
  move: { icon: 'ArrowUpDown', hue: 'slate', label: 'Moved' },
  same: { icon: 'Circle', hue: 'slate', label: 'Unchanged' },
} as const;

function Mark({ op }: { op: keyof typeof MARKS }) {
  const m = MARKS[op];
  return <span className="rvc-mark" data-hue={m.hue} title={m.label}>{op !== 'same' && <Icon name={m.icon} size="sm" />}<span className="sr-only">{m.label}</span></span>;
}

type TextLayout = 'marked' | 'apart';

/** How rewritten text is compared; shared by every place that shows changes. */
export function TextLayoutToggle() {
  const [layout, setLayout] = useGlobalPref<TextLayout>('changes.text', 'marked');
  return (
    <SegmentedControl
      label="How to compare text" iconOnly value={layout} onChange={setLayout}
      options={[{ value: 'marked', label: 'Changes marked in the text', icon: 'PenLine' }, { value: 'apart', label: 'Before and after side by side', icon: 'Columns2' }]}
    />
  );
}

/** True when something in this change is text that the toggle above affects. */
export function hasTextChange(type: EntryType, before: Entity | null | undefined, after: Entity | null | undefined, fields?: string[]): boolean {
  return !!before && !!after && changedParts(type, before, after, fields).some((p) => p.def.type === 'longtext' && !blank(p.read(before)) && !blank(p.read(after)));
}

/** A rewritten text with its words marked, or both versions side by side. */
export function TextDiff({ before, after, long }: { before: unknown; after: unknown; long: boolean }) {
  const [layout] = useGlobalPref<TextLayout>('changes.text', 'marked');
  const [a, b] = [loose(before), loose(after)];
  if (layout === 'apart' && long) {
    return (
      <div className="rvc-apart">
        <div><span className="rvc-key">Before</span><Markdown text={a} /></div>
        <div><span className="rvc-key">Now</span><Markdown text={b} /></div>
      </div>
    );
  }
  const [x, y] = [withNames(a, find), withNames(b, find)];
  // Same wording, so the difference is in what a mention points at.
  return x === y ? <DiffText before={a} after={b} /> : <DiffText before={x} after={y} />;
}

function RowEdit({ def, before, after }: { def: FieldDef; before: Record<string, unknown>; after: Record<string, unknown> }) {
  const fields = def.fields ?? [];
  const changed = fields.filter((f) => !sameJson(before[f.key], after[f.key]) && !(blank(before[f.key]) && blank(after[f.key])));
  if (!changed.length) return <TextDiff before={before} after={after} long={false} />;
  const title = fields.find((f) => f.type !== 'bool' && !changed.includes(f) && !blank(after[f.key]) && !(def.key === 'nodes' && f.key === 'key'));
  return (
    <div className="rvc-row">
      {title && <div className="rvc-line"><Value def={title} value={after[title.key]} /></div>}
      {changed.map((f) => <Change key={f.key} def={f} before={before[f.key]} after={after[f.key]} />)}
    </div>
  );
}

/** A list as what happened to its items. */
export function Items({ def, steps }: { def: FieldDef; steps: Step<unknown>[] }) {
  const [all, setAll] = useState(false);
  const same = steps.filter((s) => s.op === 'same').length;
  const one = (v: unknown): ReactNode => (v && typeof v === 'object' ? <RowText def={def} row={v as Record<string, unknown>} /> : <Markdown text={v} inline />);
  return (
    <div className="rvc-items">
      {steps.map((s, i) => (s.op === 'same' && !all ? null : (
        <div key={i} className={cx('rvc-item', `is-${s.op}`)}>
          <Mark op={s.op} />
          <div className="grow">
            {s.op === 'edit'
              ? s.before && typeof s.before === 'object' && s.after && typeof s.after === 'object'
                ? <RowEdit def={def} before={s.before as Record<string, unknown>} after={s.after as Record<string, unknown>} />
                : <TextDiff before={s.before} after={s.after} long={false} />
              : one(s.op === 'del' ? s.before : s.after)}
          </div>
        </div>
      )))}
      {same > 0 && <button type="button" className="rvc-more meta" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide unchanged' : `Show ${same} unchanged`}</button>}
    </div>
  );
}

function tally(steps: Step<unknown>[]): string {
  const n = (op: Step<unknown>['op']) => steps.filter((s) => s.op === op).length;
  return [[n('add'), 'added'], [n('edit'), 'changed'], [n('del'), 'removed'], [n('move'), 'moved']]
    .filter(([count]) => count).map(([count, verb]) => `${count} ${verb}`).join(', ');
}

/** One thing that changed, as a sentence and, when it is longer than a sentence, the text under it. */
function Change({ def, before, after }: { def: FieldDef; before: unknown; after: unknown }): ReactNode {
  const name = <span className="strong">{def.label}</span>;
  const [wasBlank, isBlank] = [blank(before), blank(after)];
  if (def.key === 'pos') return <p>{name} moved</p>;

  if (def.key === 'images') {
    const src = (v: unknown) => new Set(asRows(v).map((x) => asString(x.src)));
    const [a, b] = [src(before), src(after)];
    const added = asRows(after).filter((x) => !a.has(asString(x.src)));
    const removed = asRows(before).filter((x) => !b.has(asString(x.src)));
    return (
      <div className="rvc-change">
        {added.length > 0 && <><p>{plural(added.length, 'image')} added</p><Images value={added} /></>}
        {removed.length > 0 && <><p>{plural(removed.length, 'image')} removed</p><div className="rvc-gone"><Images value={removed} /></div></>}
        {!added.length && !removed.length && <p>Captions or order of the images changed</p>}
      </div>
    );
  }

  if (wasBlank || isBlank) {
    const value = isBlank ? before : after;
    const verb = isBlank ? 'removed' : 'added';
    if (inSentence(def)) return <div className="rvc-line">{name} {verb}<span className={cx('rvc-line', isBlank && 'rvc-gone')}><Value def={def} value={value} /></span></div>;
    return <div className="rvc-change"><p>{name} {verb}</p><div className={cx(isBlank && 'rvc-gone')}><Value def={def} value={value} /></div></div>;
  }

  if (def.type === 'refs' || def.type === 'tags') {
    const [a, b] = [asStrings(before), asStrings(after)];
    const added = b.filter((x) => !a.includes(x));
    const removed = a.filter((x) => !b.includes(x));
    if (!added.length && !removed.length) return <div className="rvc-line">{name} reordered <Value def={def} value={after} /></div>;
    return (
      <div className="rvc-line">
        {name}
        {added.length > 0 && <>added <Value def={def} value={added} /></>}
        {removed.length > 0 && <>removed <span className="rvc-line rvc-gone"><Value def={def} value={removed} /></span></>}
      </div>
    );
  }

  if ((def.type === 'list' || def.type === 'objects') && Array.isArray(before) && Array.isArray(after)) {
    const steps = diffList<unknown>(before, after);
    return <div className="rvc-change"><p>{name}: {tally(steps) || 'reordered'}</p><Items def={def} steps={steps} /></div>;
  }

  const textual = def.type === 'longtext' || def.type === 'text' || def.type === 'list' || def.type === 'objects';
  if (!textual) return <div className="rvc-line">{name} went from <Value def={def} value={before} /> to <Value def={def} value={after} /></div>;
  const brief = def.type === 'text' && loose(before).length + loose(after).length < 90;
  if (brief) return <p>{name} went from <span className="rvc-was"><Value def={def} value={before} /></span> to <span className="rvc-now"><Value def={def} value={after} /></span></p>;
  return <div className="rvc-change"><p>{name} rewritten</p><TextDiff before={before} after={after} long={def.type === 'longtext'} /></div>;
}

function PartChange({ part, before, after }: { part: Part; before: Entity; after: Entity }) {
  return <Change def={part.def} before={part.read(before)} after={part.read(after)} />;
}

/** What happened to an entry between two versions. null = it did not exist. */
export const ChangeText = memo(function ChangeText({ type, before, after, fields }: {
  type: EntryType; before: Entity | null | undefined; after: Entity | null | undefined; fields?: string[];
}) {
  const parts = useMemo(() => (before && after ? changedParts(type, before, after, fields) : []), [type, before, after, fields]);
  if (!before || !after) {
    const whole = after ?? before;
    return whole ? <EntryText entity={whole} type={type} /> : <p className="faint">Nothing was recorded for this change.</p>;
  }
  if (!parts.length) return <p className="faint">Only the order or formatting of the file changed.</p>;
  return <div className="rvc">{parts.map((p) => <PartChange key={p.key} part={p} before={before} after={after} />)}</div>;
});
