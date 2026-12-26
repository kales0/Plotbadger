// The merge dialog: which entry stays, what the merge does, and what it leaves to review.

import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import type { Entity } from '../../shared/types.ts';
import { planMerge } from '../../shared/merge.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { mergeEntities, useBadger } from '../lib/store.ts';
import { asString, plural } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Select } from '../ui/Inputs.tsx';
import { Modal } from '../ui/Modal.tsx';

interface Ask { ids: string[]; resolve: (merged: boolean) => void }
const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }));

/** Ask how to merge these entries of one collection, the first staying unless changed, and do it. Resolves false if cancelled. */
export function mergeDialog(ids: string[]): Promise<boolean> {
  useAsk.getState().ask?.resolve(false);
  return new Promise((resolve) => useAsk.setState({ ask: { ids, resolve } }));
}

const nameOf = (e: Entity): string => asString(e.name) || e.id;

function MergeForm({ list, onDone }: { list: Entity[]; onDone: (merged: boolean) => void }) {
  const entities = useBadger((s) => s.entities);
  const project = useBadger((s) => s.project);
  const [chosen, setChosen] = useState(list[0].id);
  const [ask, setAsk] = useState(true);
  const [busy, setBusy] = useState(false);
  const stays = list.find((e) => e.id === chosen) ?? list[0];
  const goes = useMemo(() => list.filter((e) => e !== stays), [list, stays]);
  const plan = useMemo(
    () => planMerge(stays, goes, Object.values(entities), project, { author: 'user', at: '', newId: () => '' }),
    [stays, goes, entities, project],
  );
  const def = COLLECTION_BY_KEY[stays.type];
  /** Entries to merge often have the same name; then the id tells them apart. */
  const alike = new Set(list.map((e) => nameOf(e).toLowerCase())).size < list.length;
  const chip = (e: Entity) => <Chip key={e.id} hue={def?.hue} icon={def?.icon} title={e.id}>{nameOf(e)}{alike && ` (${e.id})`}</Chip>;

  const submit = async () => {
    setBusy(true);
    try {
      await mergeEntities(stays.id, goes.map((e) => e.id), ask);
      onDone(true);
    } catch { setBusy(false); /* the store has shown the error */ }
  };

  const others = plan.repointed.length;
  return (
    <Modal
      open size="sm" title={`Merge ${def?.plural.toLowerCase() ?? 'entries'}`} icon={def?.icon} hue={def?.hue} onClose={() => onDone(false)}
      footer={(
        <>
          <Button variant="ghost" onClick={() => onDone(false)}>Cancel</Button>
          <Button variant="primary" data-autofocus busy={busy} onClick={() => { void submit(); }}>Merge</Button>
        </>
      )}
    >
      <div className="stack">
        <div className="row">
          <div className="stack gap-2 grow">
            <div className="ent-merge-line">
              <span className="label">Stays</span>
              {goes.length === 1 ? <span className="row">{chip(stays)}</span>
                : <Select size="sm" label="The entry that stays" value={stays.id} onChange={setChosen} options={list.map((e) => ({ value: e.id, label: alike ? `${nameOf(e)} (${e.id})` : nameOf(e) }))} />}
            </div>
            <div className="ent-merge-line"><span className="label">Folded in</span><span className="row wrap gap-1">{goes.map(chip)}</span></div>
          </div>
          {goes.length === 1 && <IconButton icon="ArrowUpDown" label="Swap" onClick={() => setChosen(goes[0].id)} />}
        </div>
        <p className="muted">
          {goes.length === 1 ? 'The folded entry moves to the trash.' : `The ${goes.length} folded entries move to the trash.`}
          {' '}{others ? `${plural(others, 'other entry', 'other entries')} will be re-pointed to the one that stays.` : 'No other entries need re-pointing.'}
          {plan.unlinked.length > 0 && ' References between the merged entries are removed.'}
        </p>
        {plan.review.length > 0 && (
          <div className="stack gap-1">
            <label className="row"><input type="checkbox" className="ent-merge-check" checked={ask} onChange={(e) => setAsk(e.target.checked)} />Leave a request for an agent to review it</label>
            <ul className="meta ent-merge-review">{plan.review.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Rendered once by the app shell. */
export function MergeHost() {
  const ask = useAsk((s) => s.ask);
  const entities = useBadger((s) => s.entities);
  const list = useMemo(() => (ask?.ids ?? []).flatMap((id) => entities[id] ?? []), [ask, entities]);
  const gone = !!ask && list.length < 2;
  // An entry can be deleted by an agent while the dialog is open. After a merge the form itself has answered.
  useEffect(() => { if (gone) { const t = setTimeout(() => { ask.resolve(false); useAsk.setState((s) => (s.ask === ask ? { ask: null } : s)); }, 1000); return () => clearTimeout(t); } }, [gone, ask]);
  if (!ask || gone) return null;
  return <MergeForm key={ask.ids.join()} list={list} onDone={(merged) => { useAsk.setState((s) => (s.ask === ask ? { ask: null } : s)); ask.resolve(merged); }} />;
}
