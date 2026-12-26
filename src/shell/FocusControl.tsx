// Picks the act or beat the whole tool looks at (lib/focus.ts). Sits in the top bar beside the branch selector.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { JSX, KeyboardEvent, ReactNode } from 'react';
import type { BadgerIndex } from '../../shared/graph.ts';
import { focusCut, setFocusTarget, useFocusTarget, useStoryFocus } from '../lib/focus.ts';
import type { FocusTarget, StoryFocus } from '../lib/focus.ts';
import { useBadger } from '../lib/store.ts';
import { asString, cx, matchScore, plural } from '../lib/util.ts';
import { useStoryModel } from '../story/StorySpine.tsx';
import type { StoryModel } from '../story/storyModel.ts';
import { Icon } from '../ui/Icon.tsx';
import { SearchInput } from '../ui/Inputs.tsx';
import { Popover, usePopover } from '../ui/Popover.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import './focus.css';

/** "Not in Act 1": goes between what is in focus and what is not. */
export function FocusSplit({ label }: { label: string }): JSX.Element {
  return <div className="focus-split" role="separator" aria-label={`Not in ${label}`}><span>Not in {label}</span></div>;
}

/** Renders a list already sorted by focus, with the "Not in …" line where it belongs. `render` must set the key. */
export function focusRows<T extends { id: string }>(items: T[], focus: StoryFocus, render: (item: T, index: number) => ReactNode): ReactNode[] {
  const cut = focusCut(items, focus);
  return items.flatMap((item, i) => [i === cut && <FocusSplit key="-split" label={focus.label} />, render(item, i)]);
}

interface PickBeat { id: string; name: string; depth: number; weight: string }
interface PickAct { id: string; name: string; beats: PickBeat[] }

/** Every act with its beats in telling order, moments under the beat they belong to. */
function actsToPick(model: StoryModel, index: BadgerIndex): PickAct[] {
  const inside = new Map<string, string[]>();
  for (const id of model.position.keys()) {
    const top = model.topOf.get(id) ?? id;
    const list = inside.get(top);
    if (list) list.push(id);
    else inside.set(top, [id]);
  }
  const beat = (id: string, top: string): PickBeat => {
    const e = index.byId.get(id);
    let depth = 0;
    const seen = new Set<string>();
    for (let cur = id; cur !== top && !seen.has(cur) && depth < 6; depth++) { seen.add(cur); cur = asString(index.byId.get(cur)?.parent) || top; }
    return { id, name: asString(e?.name) || id, depth, weight: asString(e?.weight) };
  };
  return model.acts.map((a) => ({
    id: a.id, name: a.name,
    beats: a.beats.flatMap((b) => [b.id, ...(inside.get(b.id) ?? []).filter((x) => x !== b.id)].map((id) => beat(id, b.id))),
  }));
}

type Row = { key: string; hit: boolean } & (
  | { kind: 'all' }
  | { kind: 'act'; act: PickAct; open: boolean }
  | { kind: 'beat'; beat: PickBeat; act: PickAct });

function rowsFor(acts: PickAct[], query: string, open: ReadonlySet<string>): Row[] {
  const q = query.trim();
  const all: Row[] = !q || matchScore(q, 'Whole story') ? [{ key: 'all', kind: 'all', hit: true }] : [];
  return [...all, ...acts.flatMap((act): Row[] => {
    const hit = !q || matchScore(q, act.name) > 0;
    const beats = q ? act.beats.filter((b) => matchScore(q, b.name) > 0) : open.has(act.id) ? act.beats : [];
    if (!hit && !beats.length) return [];
    return [
      { key: `act:${act.id}`, kind: 'act', act, open: beats.length > 0, hit },
      ...beats.map((b): Row => ({ key: `beat:${b.id}`, kind: 'beat', beat: b, act, hit: true })),
    ];
  })];
}

function Picker({ onPick }: { onPick: (target: FocusTarget) => void }) {
  const model = useStoryModel();
  const index = useBadger((s) => s.index);
  const target = useFocusTarget();
  const acts = useMemo(() => actsToPick(model, index), [model, index]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    const at = target?.kind === 'beat' ? acts.find((a) => a.beats.some((b) => b.id === target.id)) : acts.length === 1 ? acts[0] : undefined;
    return new Set(at ? [at.id] : []);
  });
  const rows = useMemo(() => rowsFor(acts, query, open), [acts, query, open]);
  const current = target ? `${target.kind}:${target.id}` : 'all';
  const [active, setActive] = useState(current);
  const list = useRef<HTMLDivElement>(null);
  const at = Math.max(0, rows.findIndex((r) => r.key === active));
  const activeKey = rows[at]?.key;
  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }); }, [activeKey]);

  const fold = (id: string, on: boolean) => setOpen((cur) => { const next = new Set(cur); if (on) next.add(id); else next.delete(id); return next; });
  const pick = (r: Row | undefined) => {
    if (!r) return;
    if (r.kind === 'all') onPick(null);
    else if (r.kind === 'beat') onPick({ kind: 'beat', id: r.beat.id });
    else if (r.act.id) onPick({ kind: 'act', id: r.act.id });
    else if (!query.trim()) fold('', !r.open);   // "No act" is a heading: there is nothing to focus on but its beats
  };
  const search = (q: string) => {
    setQuery(q);
    if (q.trim()) setActive(rowsFor(acts, q, open).find((r) => r.hit)?.key ?? '');
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const r = rows[at];
    const step = (by: number) => { if (rows.length) setActive(rows[(at + by + rows.length) % rows.length].key); };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) pick(r);
    // With words in the box, left and right belong to the text.
    else if (e.key === 'ArrowRight' && !query && r?.kind === 'act' && r.act.beats.length) fold(r.act.id, true);
    else if (e.key === 'ArrowLeft' && !query && r && r.kind !== 'all') { setActive(`act:${r.act.id}`); fold(r.act.id, false); }
    else return;
    e.preventDefault();
  };

  return (
    <div className="focus-pick" onKeyDown={onKeyDown}>
      <SearchInput autoFocus value={query} onChange={search} placeholder="Find an act or beat" />
      <div className="focus-list" role="listbox" aria-label="Acts and beats" ref={list}>
        {rows.map((r, i) => {
          const on = r.key === current;
          const option = {
            type: 'button' as const, role: 'option', 'aria-selected': on, 'data-active': i === at, tabIndex: -1,
            onPointerMove: () => { if (i !== at) setActive(r.key); }, onClick: () => pick(r),
          };
          if (r.kind === 'all') return <button key={r.key} {...option} className="ent-option focus-all"><Icon name="BookOpen" size="sm" /><span className="grow truncate">Whole story</span>{on && <Icon name="Check" size="sm" />}</button>;
          if (r.kind === 'act') {
            return (
              <div key={r.key} className="focus-act" role="presentation">
                {r.act.beats.length > 0 && !query.trim()
                  ? <button type="button" className="focus-fold" tabIndex={-1} aria-expanded={r.open} aria-label={`${r.open ? 'Hide' : 'Show'} the beats of ${r.act.name}`} onClick={() => { setActive(r.key); fold(r.act.id, !r.open); }}><Icon name="ChevronRight" size="sm" /></button>
                  : <span className="focus-fold" />}
                <button {...option} className="ent-option"><span className="grow truncate strong">{r.act.name}</span><span className="meta">{r.act.beats.length ? plural(r.act.beats.length, 'beat') : 'no beats'}</span>{on && <Icon name="Check" size="sm" />}</button>
              </div>
            );
          }
          const { beat } = r;
          return (
            <button key={r.key} {...option} className={cx('ent-option focus-beat', beat.weight === 'gap' && 'is-gap')} style={{ paddingLeft: `${2 + beat.depth * 1.125}rem` }}>
              <span className={cx('grow truncate', beat.weight === 'core' && 'strong', beat.depth > 0 && 'muted')}>{beat.name}</span>
              {beat.weight === 'gap' && <span className="meta">gap to fill</span>}{on && <Icon name="Check" size="sm" />}
            </button>
          );
        })}
        {rows.length === 0 && <p className="meta ent-picker-none">Nothing found</p>}
        {acts.length === 0 && <p className="meta ent-picker-none">No acts or beats yet</p>}
      </div>
    </div>
  );
}

/** The top bar's "Whole story" / "Act 1" button with its picker. */
export function FocusControl(): JSX.Element {
  const focus = useStoryFocus();
  const pop = usePopover();
  const { anchor, close } = pop;
  const label = focus.active ? focus.label : 'Whole story';
  const pick = (target: FocusTarget) => { close(); anchor?.focus(); setFocusTarget(target); };
  return (
    <span className={cx('focus-ctl', focus.active && 'is-set')}>
      <button type="button" className="focus-btn" aria-label={focus.active ? `In focus: ${label}` : 'In focus: the whole story'} {...tipProps(label)} {...pop.trigger}>
        <Icon name="Target" />
        <span className="focus-text truncate">{label}</span>
        <Icon name="ChevronDown" size="sm" className="focus-chevron" />
      </button>
      {focus.active && <button type="button" className="focus-clear" aria-label="Back to the whole story" {...tipProps('Back to the whole story')} onClick={() => { setFocusTarget(null); anchor?.focus(); }}><Icon name="X" size="sm" /></button>}
      <Popover open={pop.open} onClose={close} anchor={anchor} placement="bottom-end" width="22rem" label="Focus on part of the story"><Picker onPick={pick} /></Popover>
    </span>
  );
}
