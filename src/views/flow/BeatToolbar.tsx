// Floats above the selected beat. Rendered beside the cards, not inside one: React events from the
// toolbar and its menus would otherwise reach the card (arrow keys in a menu would move the beat).

import { NodeToolbar, Position } from '@xyflow/react';
import type { Entity } from '../../../shared/types.ts';
import { openEntity } from '../../lib/router.ts';
import { FocusButton } from '../../story/focusActions.tsx';
import { Button, Chip, IconButton, Menu } from '../../ui/index.ts';
import { useFlowActions } from './context.ts';
import { cutBeats, save, setWeight } from './edits.ts';
import { weightOf, WEIGHTS } from './model.ts';
import type { Weight } from './model.ts';

export function BeatToolbar({ beat, reading, onRead }: { beat: Entity; reading: boolean; onRead: () => void }) {
  const flow = useFlowActions();
  const { id } = beat;
  const weight = weightOf(beat);
  return (
    <NodeToolbar nodeId={id} isVisible position={Position.Top} offset={12} className="cv-panel flow-tools nopan nodrag nowheel" role="toolbar" aria-label="Beat">
      {!reading && <Button size="sm" variant="ghost" icon="BookOpen" onClick={onRead}>Read</Button>}
      <Menu
        label="Weight"
        items={WEIGHTS.map((w) => ({ label: <Chip hue={w.hue}>{w.label}</Chip>, checked: w.value === weight, onSelect: () => setWeight(id, w.value as Weight) }))}
        trigger={(p) => <Button size="sm" variant="ghost" iconEnd="ChevronDown" {...p}>{WEIGHTS.find((w) => w.value === weight)?.label ?? 'Weight'}</Button>}
      />
      <span className="flow-tools-rule" />
      <IconButton size="sm" icon="ArrowRight" label="Add a beat after this" onClick={() => flow.addAfter(id)} />
      <IconButton size="sm" icon="CornerDownRight" label="Add a moment inside this beat" onClick={() => flow.addInside(id)} />
      {beat.status !== 'cut' && <FocusButton kind="beat" id={id} />}
      <span className="flow-tools-rule" />
      {beat.status === 'cut'
        ? <IconButton size="sm" icon="Undo2" label="Bring back" onClick={() => save(id, { status: 'seed' })} />
        : <IconButton size="sm" icon="Scissors" label="Cut from the story" onClick={() => { void cutBeats([id]); }} />}
      <IconButton size="sm" icon="Trash2" variant="danger" label="Delete" onClick={() => flow.remove([id])} />
      <IconButton size="sm" icon="Maximize2" label="Open full view" onClick={() => openEntity(id)} />
    </NodeToolbar>
  );
}
