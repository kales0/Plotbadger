// A fact in a list: the fact itself in full, its marks, and everything else on expanding.

import { memo } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { EntityActions, MarkdownEditor, ReviewDot, Slide, useFlash } from '../../entity/index.ts';
import { useFocusLevel } from '../../lib/focus.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity } from '../../lib/store.ts';
import { asRows, asString, cx, plural } from '../../lib/util.ts';
import { Chip, Icon, IconButton, OptionSelect, Tooltip } from '../../ui/index.ts';
import { FactSheet } from './FactSheet.tsx';
import { categoryHue, categoryIcon, CERTAINTIES, setField, weakText } from './loreModel.ts';
import type { Fact } from './loreModel.ts';

export const FACT_DRAG = 'application/x-plotbadger-lore';

export interface FactRowProps {
  fact: Fact;
  open: boolean;
  onToggle: (id: string) => void;
  onPick: (id: string) => void;
  onCreated: (id: string) => void;
  /** Can be dragged into another group. */
  draggable?: boolean;
  /** Show the category icon (lists that are not grouped by category). */
  showCategory?: boolean;
  /** What to do about it, under the fact. */
  children?: ReactNode;
}

/** What is wrong with a fact, in two words each. */
function FactMarks({ fact }: { fact: Fact }) {
  return (
    <>
      {fact.weak.length > 0 && <Tooltip label={weakText(fact)}><Chip hue="butter" icon="TriangleAlert">weak foundation</Chip></Tooltip>}
      {fact.tensions.length > 0 && <Chip hue="coral" icon="Zap">in tension</Chip>}
    </>
  );
}

export const FactRow = memo(function FactRow({ fact, open, onToggle, onPick, onCreated, draggable, showCategory, children }: FactRowProps) {
  const { id, e } = fact;
  const flash = useFlash(id);
  const faded = useFocusLevel(id) === 'out';
  const name = asString(e.name) || id;
  const steps = asRows(e.rationale?.chain).length;
  const facts = [
    fact.restsOn.length > 0 && `rests on ${fact.restsOn.length}`,
    fact.supports.length > 0 && `holds up ${fact.supports.length}`,
    fact.reasoned && (steps ? `${plural(steps, 'step')} of reasoning` : 'reasoning started'),
    fact.implications.length > 0 && plural(fact.implications.length, 'implication'),
    fact.evidence.length > 0 && `seen in ${fact.evidence.length}`,
    fact.bare && 'unreasoned',
  ].filter(Boolean).join(' · ');
  const drag = (ev: DragEvent) => { ev.dataTransfer.setData(FACT_DRAG, id); ev.dataTransfer.effectAllowed = 'move'; };
  return (
    <article className={cx('lore-row', open && 'is-open', faded && 'is-unfocused', flash && 'flash')} data-fact={id}>
      <div className="lore-row-side">
        <IconButton icon={open ? 'ChevronDown' : 'ChevronRight'} size="sm" label={open ? 'Collapse' : 'Expand'} aria-expanded={open} onClick={() => onToggle(id)} />
        {draggable && <span className="lore-grip" draggable onDragStart={drag} title="Drag to another group" aria-hidden><Icon name="GripVertical" size="sm" /></span>}
      </div>
      <div className="lore-row-main">
        <div className="lore-row-head">
          {showCategory && <span className="hue-ink" data-hue={categoryHue(fact.category)}><Icon name={categoryIcon(fact.category)} /></span>}
          {open
            ? <div className="grow"><MarkdownEditor singleLine className="strong" label="Name" value={e.name} placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
            : <button type="button" className="lore-row-name grow strong" onClick={() => onToggle(id)}>{name}</button>}
          <EntityActions id={id} className="lore-quiet is-over" />
          <FactMarks fact={fact} />
          <ReviewDot id={id} />
          <OptionSelect label="Certainty" placeholder="Certainty…" value={fact.certainty || undefined} options={CERTAINTIES} onChange={(v) => setField(id, 'certainty', v)} />
          <IconButton icon="PanelRight" size="sm" label="Open in panel" className="lore-quiet" onClick={() => openEntity(id)} />
        </div>
        <MarkdownEditor label="The fact" value={e.summary} placeholder="Write the fact" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
        {!open && facts && <button type="button" className="lore-row-meta meta" onClick={() => onToggle(id)}>{facts}</button>}
        {children && <div className="lore-row-act">{children}</div>}
        <Slide open={open}><FactSheet fact={fact} onPick={onPick} onCreated={onCreated} /></Slide>
      </div>
    </article>
  );
});
