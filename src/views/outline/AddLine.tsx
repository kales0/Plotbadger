// Adding in place: the quiet "+" between two rows and the name field it turns into.

import { useEffect, useRef, useState } from 'react';
import { Button, IconButton, SegmentedControl, TextInput } from '../../ui/index.ts';
import { cx } from '../../lib/util.ts';
import type { BeatKind, Spot } from './model.ts';
import { spotKey } from './model.ts';

export interface Adding {
  /** The spot being filled, or null while nothing is being added. 'act' adds an act at the end. */
  at: Spot | 'act' | null;
  start: (at: Spot | 'act') => void;
  /** Close the field, but only if it is still the one that was opened at this place. */
  cancel: (key: string) => void;
  /** Resolves true once created. */
  commit: (name: string, kind: BeatKind) => Promise<boolean>;
  /** Text typed so far, so it follows when she clicks another "+". */
  draft: { current: { text: string; kind: BeatKind } };
}

export const addKey = (at: Spot | 'act' | null): string => (at === null ? '' : at === 'act' ? 'act' : spotKey(at));

export function AddLine({ adding, act }: { adding: Adding; act?: boolean }) {
  const { draft } = adding;
  const [text, setText] = useState(draft.current.text);
  const [kind, setKind] = useState<BeatKind>(draft.current.kind);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const key = addKey(adding.at);

  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }); }, []);

  const change = (value: string) => { setText(value); draft.current.text = value; };
  const close = () => { draft.current.text = ''; adding.cancel(key); };
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await adding.commit(text.trim(), kind);
    if (ok) return;           // the field has moved on to the next place
    setBusy(false);
    input.current?.focus();
  };
  // An empty field goes away by itself. Later, so that a click on another "+" is not moved from under the pointer.
  const onBlur = () => {
    window.setTimeout(() => {
      if (box.current && !box.current.contains(document.activeElement) && document.hasFocus() && !draft.current.text.trim()) adding.cancel(key);
    }, 250);
  };

  return (
    <div ref={box} className="ol-add" onBlur={onBlur} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}>
      <span className="ol-marker"><span className={cx('ol-mark', act ? 'is-act' : kind === 'gap' ? 'is-gap' : 'is-major')} /></span>
      <TextInput ref={input} autoFocus value={text} onChange={change} onEnter={() => { void submit(); }} readOnly={busy} placeholder={act ? 'Act name' : 'Beat name'} aria-label={act ? 'Name of the new act' : 'Name of the new beat'} />
      {!act && (
        <SegmentedControl<BeatKind> label="What to add" value={kind} onChange={(k) => { setKind(k); draft.current.kind = k; }}
          options={[{ value: 'beat', label: 'Beat' }, { value: 'gap', label: 'Gap to fill' }]} />
      )}
      <Button variant="primary" busy={busy} disabled={!text.trim()} onClick={() => { void submit(); }}>Add</Button>
      <IconButton icon="X" label="Cancel" onClick={close} />
    </div>
  );
}

/** The seam between two rows. */
export function InsertPoint({ spot, adding, enabled }: { spot: Spot; adding: Adding; enabled: boolean }) {
  if (addKey(adding.at) === spotKey(spot)) return <AddLine key={spotKey(spot)} adding={adding} />;
  return (
    <div className="ol-seam">
      {enabled && (
        <button type="button" className="ol-plus" aria-label="Add a beat here" title="Add a beat here" onClick={() => adding.start(spot)}>
          <span className="ol-plus-sign" aria-hidden />
        </button>
      )}
    </div>
  );
}
