// "+ Filter", the active filters as chips, and the small editor behind both.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { EntityChip, EntityPickerPanel } from '../../entity/index.ts';
import { asNumber, matchScore } from '../../lib/util.ts';
import { Button, Chip, Icon, moveFocus, Popover, SearchInput, SegmentedControl, Select, TextInput, usePopover } from '../../ui/index.ts';
import type { TriggerProps } from '../../ui/index.ts';
import { choicesFor, describeFilter, filterProps, isComplete, newFilter, OP_LABELS, propOf } from './filters.ts';
import type { Filter, FilterOp, FilterProp } from './filters.ts';
import type { Context } from './query.ts';

const DAY_CHOICES = [1, 7, 30, 90];
/** What changed comes first: it is asked for most, and a collection's own fields can run to thirty and more. */
const SECTIONS = ['Changes', 'Entry', 'Fields'] as const;

function ChoiceList({ prop, filter, onChange, c }: { prop: FilterProp; filter: Filter; onChange: (f: Filter) => void; c: Context }) {
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const choices = useMemo(() => choicesFor(prop, c), [prop, c]);
  const values = filter.values ?? [];
  const shown = query ? choices.filter((x) => matchScore(query, x.label) > 0) : choices;
  if (!choices.length) return <p className="meta">Nothing to choose from yet</p>;
  return (
    <>
      {choices.length > 12 && <SearchInput value={query} onChange={setQuery} placeholder="Find" />}
      <div className="lst-choices" ref={list} onKeyDown={(e) => moveFocus(e, list)}>
        {shown.map((x) => {
          const on = values.includes(x.value);
          return (
            <button key={x.value} type="button" role="checkbox" aria-checked={on} className="ui-menu-item" onClick={() => onChange({ ...filter, values: on ? values.filter((v) => v !== x.value) : [...values, x.value] })}>
              <span className="lst-checkbox">{on && <Icon name="Check" size="sm" />}</span>
              <Chip hue={x.hue ?? 'slate'} outline={!x.value}>{x.label}</Chip>
            </button>
          );
        })}
      </div>
    </>
  );
}

function NumberBox({ value, label, onChange }: { value: number | undefined; label: string; onChange: (n: number | undefined) => void }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  return <input type="number" step="any" className="ui-input" aria-label={label} placeholder={label} value={text} onChange={(e) => { setText(e.target.value); onChange(asNumber(e.target.value)); }} />;
}

/** Edits one filter. Every change applies at once, so the list answers while you choose. */
function FilterEditor({ filter, prop, onChange, c, onBack }: { filter: Filter; prop: FilterProp; onChange: (f: Filter) => void; c: Context; onBack?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector<HTMLElement>('.lst-fbody :is(input, button, select)')?.focus({ preventScroll: true }); }, []);
  const setOp = (op: string) => onChange({ ...filter, op: op as FilterOp });
  let body: ReactNode = null;
  if (prop.kind === 'flag') {
    body = <SegmentedControl label={prop.label} value={filter.op === 'no' ? 'no' : 'yes'} onChange={setOp} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} />;
  } else if (prop.kind === 'days') {
    body = (
      <>
        <div className="row wrap gap-1">{DAY_CHOICES.map((d) => <Button key={d} size="sm" variant={filter.days === d ? 'primary' : 'soft'} onClick={() => onChange({ ...filter, days: d })}>{d === 1 ? 'Day' : `${d} days`}</Button>)}</div>
        <div className="row"><NumberBox key={DAY_CHOICES.includes(filter.days ?? 0) ? filter.days : 'own'} label="Days" value={filter.days} onChange={(days) => onChange({ ...filter, days })} /><span className="meta">days</span></div>
      </>
    );
  } else if (filter.op === 'any' || filter.op === 'none') {
    const values = filter.values ?? [];
    body = prop.kind === 'entries' ? (
      <>
        {values.length > 0 && <div className="row wrap gap-1">{values.map((id) => <EntityChip key={id} id={id} onRemove={() => onChange({ ...filter, values: values.filter((x) => x !== id) })} />)}</div>}
        <EntityPickerPanel multi allowCreate={false} to={prop.to} value={values} onChange={(ids) => onChange({ ...filter, values: ids })} placeholder="Find an entry" />
      </>
    ) : <ChoiceList prop={prop} filter={filter} onChange={onChange} c={c} />;
  } else if (filter.op === 'range') {
    body = <div className="row"><NumberBox label="From" value={filter.min} onChange={(min) => onChange({ ...filter, min })} /><span className="meta">to</span><NumberBox label="To" value={filter.max} onChange={(max) => onChange({ ...filter, max })} /></div>;
  } else if (filter.op === 'contains') {
    body = <TextInput value={filter.text ?? ''} onChange={(text) => onChange({ ...filter, text })} aria-label={`${prop.label} contains`} placeholder="Words" />;
  }
  return (
    <div className="lst-feditor" ref={box}>
      <div className="row">
        {onBack && <button type="button" className="ui-iconbtn is-ghost is-sm" aria-label="Back to all filters" onClick={onBack}><Icon name="ChevronLeft" size="sm" /></button>}
        <span className="strong grow truncate">{prop.label}</span>
        {prop.kind !== 'flag' && prop.ops.length > 1 && <Select size="sm" label="Condition" value={filter.op} onChange={setOp} options={prop.ops.map((op) => ({ value: op, label: OP_LABELS[op] }))} />}
      </div>
      {body && <div className="lst-fbody">{body}</div>}
    </div>
  );
}

/** Calls `done` when a popover goes from open to closed, whichever way it was closed. */
function useOnClose(open: boolean, done: () => void): void {
  const was = useRef(false);
  const run = useRef(done);
  run.current = done;
  useEffect(() => { if (was.current && !open) run.current(); was.current = open; }, [open]);
}

export interface FilterBarProps { filters: Filter[]; onChange: (filters: Filter[]) => void; c: Context }

/** The button that lists everything the collection can be filtered by. */
export function AddFilter({ filters, onChange, c }: FilterBarProps) {
  const pop = usePopover();
  const [editing, setEditing] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const props = filterProps(c.def);
  const current = filters.find((f) => f.id === editing);
  const prop = current && propOf(c.def, current.key);
  useOnClose(pop.open, () => { setEditing(null); setQuery(''); if (filters.some((f) => !isComplete(f))) onChange(filters.filter(isComplete)); });
  const found = props.filter((p) => !query || matchScore(query, p.label) > 0);
  // In the order of the menu, so that Enter takes the one at its top.
  const shown = SECTIONS.flatMap((section) => found.filter((p) => p.section === section));
  const pick = (p: FilterProp) => { const f = newFilter(p); onChange([...filters.filter(isComplete), f]); setEditing(f.id); };
  return (
    <>
      <Button icon="ListFilter" {...pop.trigger}>Filter</Button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="21rem" label="Add a filter">
        {current && prop ? (
          <FilterEditor key={current.id} filter={current} prop={prop} c={c} onBack={() => setEditing(null)} onChange={(f) => onChange(filters.map((x) => (x.id === f.id ? f : x)))} />
        ) : (
          <div className="lst-fmenu" ref={list} onKeyDown={(e) => moveFocus(e, list)}>
            <SearchInput autoFocus value={query} onChange={setQuery} placeholder="Filter by…" onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0]); } }} />
            {SECTIONS.map((section) => {
              const items = shown.filter((p) => p.section === section);
              return items.length > 0 && (
                <div key={section}>
                  <div className="ui-menu-heading label">{section === 'Entry' ? 'Any entry' : section === 'Fields' ? c.def.plural : section}</div>
                  {items.map((p) => <button key={p.key} type="button" className="ui-menu-item" onClick={() => pick(p)}><Icon name={p.icon} /><span className="ui-menu-label">{p.label}</span></button>)}
                </div>
              );
            })}
            {!shown.length && <p className="meta ent-picker-none">Nothing matches</p>}
          </div>
        )}
      </Popover>
    </>
  );
}

function FilterChip({ filter, prop, c, onChange, onRemove }: { filter: Filter; prop: FilterProp; c: Context; onChange: (f: Filter) => void; onRemove: () => void }) {
  const pop = usePopover();
  useOnClose(pop.open, () => { if (!isComplete(filter)) onRemove(); });
  const trigger: TriggerProps = pop.trigger;
  return (
    <span className="ui-chip lst-filter" data-hue="lavender">
      <button type="button" className="ui-chip-main" {...trigger}><span className="ui-chip-label">{prop.label.replace(/…$/, '')}: <span className="strong">{describeFilter(filter, prop, c)}</span></span></button>
      <button type="button" className="ui-chip-x" aria-label={`Remove the filter ${prop.label}`} onClick={onRemove}><Icon name="X" size="sm" /></button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="21rem" label={`Filter: ${prop.label}`}>
        <FilterEditor filter={filter} prop={prop} c={c} onChange={onChange} />
      </Popover>
    </span>
  );
}

export function FilterChips({ filters, onChange, c }: FilterBarProps) {
  return (
    <>
      {filters.map((f) => {
        const prop = propOf(c.def, f.key);
        return prop && (
          <FilterChip key={f.id} filter={f} prop={prop} c={c} onChange={(next) => onChange(filters.map((x) => (x.id === f.id ? next : x)))} onRemove={() => onChange(filters.filter((x) => x.id !== f.id))} />
        );
      })}
    </>
  );
}
