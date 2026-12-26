// The reasoning chain: a seed, then steps that read as one line of thought. Extends backwards
// ("why?") and forwards ("so what follows?") from any point.

import { useRef, useState } from 'react';
import type { Rationale, RationaleStep } from '../../shared/types.ts';
import { RATIONALE_KINDS } from '../../shared/schema.ts';
import type { SaveResult } from '../lib/drafts.ts';
import { useRows } from '../lib/drafts.ts';
import { useReorder } from '../lib/reorder.ts';
import { asRows, asString, cx } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { OptionSelect } from '../ui/Inputs.tsx';
import { Markdown } from './Markdown.tsx';
import { MarkdownEditor } from './MarkdownEditor.tsx';

type Kind = RationaleStep['kind'];

const kindOf = (kind: unknown) => RATIONALE_KINDS.find((k) => k.value === kind) ?? RATIONALE_KINDS[0];
const KIND_OPTIONS = RATIONALE_KINDS.map(({ value, label, hue }) => ({ value, label, hue }));

const PROMPTS: Record<Kind, string> = {
  because: 'Why is that so? What makes it plausible in this world?',
  therefore: 'What follows from it? Who reacts, what changes?',
  but: 'What stands in the way, or what does it cost?',
  assume: 'What does this rest on that is not established yet?',
  question: 'What do we still not know?',
};

const ADD: { kind: Kind; label: string; icon: string }[] = [
  { kind: 'because', label: 'Why is that so?', icon: 'ArrowUp' },
  { kind: 'therefore', label: 'So what follows?', icon: 'ArrowDown' },
];
const ADD_MORE: { kind: Kind; label: string }[] = [
  { kind: 'but', label: 'But…' },
  { kind: 'assume', label: 'Assuming…' },
  { kind: 'question', label: 'Open question' },
];

export interface RationaleEditorProps {
  value: unknown;
  /** Receives the whole rationale, or undefined when it is empty. */
  onChange: (value: Rationale | undefined) => SaveResult;
}

/** Seed + chain editor. value is Entity.rationale. */
export function RationaleEditor({ value, onChange }: RationaleEditorProps) {
  const current: Rationale = value && typeof value === 'object' && !Array.isArray(value) ? (value as Rationale) : typeof value === 'string' ? { seed: value } : {};
  const latest = useRef(current);
  latest.current = current;
  const commit = (patch: Partial<Rationale>): SaveResult => {
    const next: Rationale = { ...latest.current, ...patch };
    latest.current = next;
    if (!next.seed) delete next.seed;
    if (!next.chain?.length) delete next.chain;
    return onChange(Object.keys(next).length ? next : undefined);
  };
  const chain = useRows(asRows<RationaleStep>(current.chain), (rows) => commit({ chain: rows }));
  const drag = useReorder(chain.move, chain.rows.length);
  const [focus, setFocus] = useState<string | null>(null);

  const add = (i: number, kind: Kind) => {
    void chain.insert(i, { kind, text: '' });
    setFocus(chain.keys[i]);
  };

  return (
    <div className="rat">
      <div className="rat-seed" data-hue="butter">
        <span className="rat-node"><Icon name="Sprout" size="sm" /></span>
        <div className="rat-body">
          <span className="rat-kind label">Seed</span>
          <MarkdownEditor value={current.seed} onChange={(seed) => commit({ seed: seed.trim() ? seed : undefined })} label="Seed" placeholder="The starting idea, before any reasoning. What is simply true here?" className="rat-seed-text" />
        </div>
      </div>
      {chain.rows.map((step, i) => {
        const k = kindOf(step.kind);
        const key = chain.keys[i];
        return (
          <div key={key} className="rat-step" data-hue={k.hue} data-kind={k.value} {...drag.row(i)}>
            <button type="button" className="rat-node" {...drag.handle(i)} title="Drag to reorder"><Icon name="GripVertical" size="sm" /></button>
            <div className="rat-body">
              <div className="row gap-1">
                <OptionSelect value={k.value} options={KIND_OPTIONS} clearable={false} label="Kind of step" onChange={(v) => { void chain.update(i, (s) => ({ ...s, kind: v as Kind })); }} />
                <span className="spacer" />
                <span className="row gap-1 rat-tools">
                  {ADD.map((a) => (
                    <button key={a.kind} type="button" className="rat-ask" onClick={() => add(i + 1, a.kind)} title={`Add a "${kindOf(a.kind).label.toLowerCase()}" step after this one`}>
                      <Icon name="Plus" size="sm" />{a.kind === 'because' ? 'why?' : 'so?'}
                    </button>
                  ))}
                  <IconButton icon="X" size="sm" label="Remove step" onClick={() => { void chain.remove(i); }} />
                </span>
              </div>
              <MarkdownEditor
                value={step.text} placeholder={PROMPTS[k.value as Kind]} label={k.label} autoFocus={focus === key}
                onChange={(text) => chain.update(chain.at(key), (s) => ({ ...s, text }))}
                onSubmit={() => add(i + 1, 'therefore')}
                onDeleteEmpty={() => { void chain.remove(i); }}
              />
            </div>
          </div>
        );
      })}
      <div className="rat-more">
        <span className="rat-node" aria-hidden><Icon name="Plus" size="sm" /></span>
        <div className="row wrap gap-1">
          {ADD.map((a) => <Button key={a.kind} size="sm" icon={a.icon} hue={kindOf(a.kind).hue} tip={kindOf(a.kind).help} onClick={() => add(chain.rows.length, a.kind)}>{a.label}</Button>)}
          {ADD_MORE.map((a) => <Button key={a.kind} size="sm" variant="ghost" tip={kindOf(a.kind).help} onClick={() => add(chain.rows.length, a.kind)}>{a.label}</Button>)}
        </div>
      </div>
    </div>
  );
}

/** Read-only version of the chain for cards and boards. limit cuts it short. */
export function RationaleView({ value, limit, className }: { value: unknown; limit?: number; className?: string }) {
  if (!value || typeof value !== 'object') return null;
  const seed = asString((value as Rationale).seed);
  const steps = asRows<RationaleStep>((value as Rationale).chain);
  const shown = limit === undefined ? steps : steps.slice(0, limit);
  if (!seed && !steps.length) return null;
  return (
    <div className={cx('ratv', className)}>
      {seed && <p className="ratv-row" data-hue="butter"><span className="ratv-kind">Seed</span><Markdown inline text={seed} /></p>}
      {shown.map((s, i) => {
        const k = kindOf(s.kind);
        return <p key={i} className="ratv-row" data-hue={k.hue}><span className="ratv-kind">{k.label}</span><Markdown inline text={s.text} /></p>;
      })}
      {shown.length < steps.length && <p className="meta">and {steps.length - shown.length} more</p>}
    </div>
  );
}
