// A fact in a list: the fact itself in full, its marks, and everything else on expanding.

import { memo } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { EntityActions, EntityChip, MarkdownEditor, ReviewDot, Slide, useFlash } from '../../entity/index.ts';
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

const TIES_SHOWN = 3;

/** The facts on the other end of a tie, by name: the first few, and how many more there are. */
function Ties({ label, ids, onPick, onMore }: { label: string; ids: string[]; onPick: (id: string) => void; onMore: () => void }) {
  if (!ids.length) return null;
  return (
    <span className="lore-row-ties">
      <span className="lore-row-word">{label}</span>
      {ids.slice(0, TIES_SHOWN).map((x) => <EntityChip key={x} id={x} onClick={() => onPick(x)} />)}
      {ids.length > TIES_SHOWN && <button type="button" className="lore-row-rest meta" onClick={onMore}>+{ids.length - TIES_SHOWN} more</button>}
    </span>
  );
}

export const FactRow = memo(function FactRow({ fact, open, onToggle, onPick, onCreated, draggable, showCategory, children }: FactRowProps) {
  const { id, e } = fact;
  const flash = useFlash(id);
  const faded = useFocusLevel(id) === 'out';
  const name = asString(e.name) || id;
  const steps = asRows(e.rationale?.chain).length;
  const facts = [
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
          {/* The room beside a short name still opens the row, as the name itself does. */}
          <div className="lore-row-title" onClick={(ev) => { if (!open && ev.target === ev.currentTarget) onToggle(id); }}>
            {open
              ? <div className="lore-row-edit"><MarkdownEditor singleLine className="strong" label="Name" value={e.name} placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
              : <button type="button" className="lore-row-name strong" onClick={() => onToggle(id)}>{name}</button>}
            <ReviewDot id={id} />
          </div>
          <div className="lore-row-tags">
            <FactMarks fact={fact} />
            <OptionSelect label="Certainty" placeholder="Certainty…" value={fact.certainty || undefined} options={CERTAINTIES} onChange={(v) => setField(id, 'certainty', v)} />
            <EntityActions id={id} className="lore-quiet" />
            <IconButton icon="Maximize2" size="sm" label="Open full view" className="lore-quiet" onClick={() => openEntity(id)} />
          </div>
        </div>
        <MarkdownEditor label="The fact" value={e.summary} placeholder="Write the fact" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
        {!open && (fact.restsOn.length > 0 || fact.supports.length > 0 || facts) && (
          <div className="lore-row-meta">
            <Ties label="rests on" ids={fact.restsOn} onPick={onPick} onMore={() => onToggle(id)} />
            <Ties label="holds up" ids={fact.supports} onPick={onPick} onMore={() => onToggle(id)} />
            {facts && <button type="button" className="lore-row-rest meta" onClick={() => onToggle(id)}>{facts}</button>}
          </div>
        )}
        {children && <div className="lore-row-act">{children}</div>}
        <Slide open={open}><FactSheet fact={fact} onPick={onPick} onCreated={onCreated} /></Slide>
      </div>
    </article>
  );
});
