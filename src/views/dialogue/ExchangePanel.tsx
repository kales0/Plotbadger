// The selected exchange, beside the diagram.

import { useRef } from 'react';
import { IconButton } from '../../ui/index.ts';
import { arrowToCell, useWantedCell } from './cells.ts';
import { ExchangeFacts, ExchangeTools, PromptText, ResponseText, RowMark, useNoting } from './ExchangeBody.tsx';
import type { ExchangeEdits, RowChange } from './exchanges.ts';
import { kindOf } from './kinds.ts';
import { AddMenu, KindMark } from './KindMenu.tsx';
import type { Mark } from './sim.ts';
import type { Tree, Twig } from './tree.ts';

export function ExchangePanel({ twig, tree, edits, mark, change, want, onWanted, onClose }: {
  mark?: Mark; change?: RowChange; twig: Twig; tree: Tree; edits: ExchangeEdits; want: string | null; onWanted: () => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [noting, setNoting] = useNoting();
  const { key } = twig.row;
  useWantedCell(box, want, onWanted);
  return (
    <section className="dlg-panel" aria-label="Exchange" ref={box} onKeyDown={(e) => { arrowToCell(e, box.current); }}>
      <header className="row">
        <KindMark kind={twig.row.kind} onChange={(kind) => { void Promise.resolve(edits.set(key, 'kind', kind)).catch(() => undefined); }}>{kindOf(twig.row.kind).label}</KindMark>
        <RowMark change={change} />
        <span className="spacer" />
        <AddMenu onPick={(kind) => edits.add(key, kind)} trigger={(p) => <IconButton icon="Plus" size="sm" label="Add a follow-up" {...p} />} />
        <IconButton icon="Trash2" size="sm" variant="danger" label="Delete this exchange" onClick={() => { void edits.remove(key).then((gone) => { if (gone) onClose(); }); }} />
        <IconButton icon="X" size="sm" label="Close (Esc)" onClick={onClose} />
      </header>
      <div className="dlg-panel-text" data-cells={key}>
        <PromptText twig={twig} edits={edits} />
        <ResponseText twig={twig} edits={edits} />
        <ExchangeFacts twig={twig} edits={edits} active mark={mark} noting={noting} onNoting={setNoting} />
      </div>
      <ExchangeTools twig={twig} tree={tree} edits={edits} noting={noting} onNoting={setNoting} />
    </section>
  );
}
