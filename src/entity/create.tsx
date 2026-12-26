// Creating entities: the quick-create dialog and its helpers.

import { useState } from 'react';
import { create } from 'zustand';
import type { CollectionKey, Entity } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { createEntity, useEntity, useBadger } from '../lib/store.ts';
import { openEntity } from '../lib/router.ts';
import { asString, isEmpty } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import type { ButtonProps } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Field, TextArea, TextInput, Toggle } from '../ui/Inputs.tsx';
import { Modal } from '../ui/Modal.tsx';
import { fieldLabel, fieldText } from './fieldText.ts';

export type Preset = Partial<Entity>;

/** Entries that are about the planning itself rather than one version of the story. */
const NEVER_BRANCHED: CollectionKey[] = ['branches', 'requests', 'questions', 'ideas', 'inspirations'];

interface Ask { type: CollectionKey; preset: Preset; resolve: (e: Entity | null) => void }
const useAsk = create<{ ask: Ask | null }>(() => ({ ask: null }));

/** Ask for a name in a small dialog, create the entry, resolve with it (null if cancelled). Does not open it. */
export function quickCreate(type: CollectionKey, preset: Preset = {}): Promise<Entity | null> {
  useAsk.getState().ask?.resolve(null);
  return new Promise((resolve) => useAsk.setState({ ask: { type, preset, resolve } }));
}

/** Create an entry and open it in the drawer. Asks for a name unless preset.name is given. */
export async function createAndOpen(type: CollectionKey, preset: Preset = {}): Promise<Entity | null> {
  const e = asString(preset.name).trim() ? await createEntity(type, preset).catch(() => null) : await quickCreate(type, preset);
  if (e) openEntity(e.id);
  return e;
}

/** "New <collection>" button. Opens the dialog, then the new entry. */
export function NewButton({ type, preset, children, ...rest }: { type: CollectionKey; preset?: Preset } & Omit<ButtonProps, 'type'>) {
  return (
    <Button icon="Plus" variant="primary" {...rest} onClick={() => { void createAndOpen(type, preset); }}>
      {children ?? `New ${COLLECTION_BY_KEY[type].singular.toLowerCase()}`}
    </Button>
  );
}

/** The quick-create dialog, controlled. Usually reached through quickCreate / createAndOpen / <NewButton>. */
export function QuickCreate({ type, preset = {}, onDone }: { type: CollectionKey; preset?: Preset; onDone: (e: Entity | null) => void }) {
  const def = COLLECTION_BY_KEY[type];
  const branch = useEntity(useBadger((s) => s.activeBranch) ?? undefined);
  const offerBranch = !!branch && !preset.branches && !NEVER_BRANCHED.includes(type);
  const [name, setName] = useState(asString(preset.name));
  const [summary, setSummary] = useState(asString(preset.summary));
  const [onlyBranch, setOnlyBranch] = useState(true);
  const [busy, setBusy] = useState(false);
  const find = (id: string) => useBadger.getState().entities[id];
  const given = Object.entries(preset).filter(([k, v]) => k !== 'name' && k !== 'summary' && k !== 'pos' && !isEmpty(v));

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      onDone(await createEntity(type, {
        ...preset,
        name: name.trim(),
        ...(summary.trim() ? { summary: summary.trim() } : {}),
        ...(offerBranch && onlyBranch ? { branches: [branch.id] } : {}),
      }));
    } catch { setBusy(false); /* the store has shown the error; keep the text */ }
  };

  return (
    <Modal
      open size="sm" title={`New ${def.singular.toLowerCase()}`} icon={def.icon} hue={def.hue} onClose={() => onDone(null)}
      footer={(
        <>
          <Button variant="ghost" onClick={() => onDone(null)}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!name.trim()} onClick={() => { void submit(); }}>Create</Button>
        </>
      )}
    >
      <div className="stack">
        <Field label="Name"><TextInput autoFocus value={name} onChange={setName} onEnter={() => { void submit(); }} placeholder="A working title is fine" /></Field>
        <Field label={def.summaryLabel ?? 'Summary'}>
          <TextArea value={summary} onChange={setSummary} placeholder="Optional. One or two sentences." onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void submit(); }} />
        </Field>
        {given.length > 0 && (
          <div className="row wrap gap-1">
            {given.map(([k, v]) => <Chip key={k} hue={def.hue} outline>{fieldLabel(type, k)}: {fieldText(type, k, v, find)}</Chip>)}
          </div>
        )}
        {offerBranch && <Toggle checked={onlyBranch} onChange={setOnlyBranch} label={`Only in the branch "${asString(branch.name)}"`} />}
      </div>
    </Modal>
  );
}

/** Rendered once by the app shell. */
export function QuickCreateHost() {
  const ask = useAsk((s) => s.ask);
  if (!ask) return null;
  return <QuickCreate type={ask.type} preset={ask.preset} onDone={(e) => { useAsk.setState({ ask: null }); ask.resolve(e); }} />;
}
