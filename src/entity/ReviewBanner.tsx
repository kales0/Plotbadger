// What an agent changed in an entry since it was last looked at, with Accept and Revert.

import { useState } from 'react';
import { acceptReview, revertReview, useBadger, useEntity } from '../lib/store.ts';
import { actorLabel, asStrings, fullDate, timeAgo } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { confirm } from '../ui/Modal.tsx';
import { fieldLabel } from './fieldText.ts';
import { EntityDiff } from './HistoryPanel.tsx';

export interface ReviewBannerProps {
  id: string;
  /**
   * For a host that marks the changes on the fields themselves, so that they are never listed a second time here:
   * 'always' when they are marked already, otherwise whether they are and how "Show changes" switches that.
   */
  marks?: 'always' | { shown: boolean; toggle: () => void };
}

/** What an agent changed since you last looked, with Accept and Revert. Renders nothing when reviewed. */
export function ReviewBanner({ id, marks }: ReviewBannerProps) {
  const mark = useBadger((s) => s.review[id]);
  const entity = useEntity(id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!mark) return null;
  const type = entity?.type ?? mark.baseline?.type;
  const fields = asStrings(mark.fields);
  const what = mark.kind === 'updated' ? `changed ${fields.map((f) => fieldLabel(type, f)).join(', ') || 'this entry'}` : mark.kind === 'created' ? 'created this entry' : 'deleted this entry';
  const revert = async () => {
    const yes = await confirm({
      title: mark.kind === 'created' ? 'Remove this new entry?' : 'Undo the agent\'s changes?',
      message: mark.kind === 'created' ? 'It will be moved to the trash.' : 'The entry goes back to how it was before the first unreviewed change. Edits you made since then are undone too.',
      confirmLabel: mark.kind === 'created' ? 'Remove' : 'Undo changes', danger: true,
    });
    if (!yes) return;
    setBusy(true);
    await revertReview(id).catch(() => undefined);
    setBusy(false);
  };
  return (
    <div className="ed-review" data-hue="butter" role="status">
      <div className="row wrap gap-2">
        <Icon name="Bot" />
        <span className="ed-review-text"><span className="strong">{actorLabel(mark.by)}</span> {what} <span className="meta" title={fullDate(mark.at)}>{timeAgo(mark.at)}</span></span>
        <span className="row gap-1">
          {mark.kind === 'updated' && marks !== 'always' && (marks
            ? <Button size="sm" variant="ghost" onClick={marks.toggle} aria-pressed={marks.shown}>{marks.shown ? 'Hide changes' : 'Show changes'}</Button>
            : <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide changes' : 'Show changes'}</Button>)}
          <Button size="sm" icon="Undo2" busy={busy} onClick={() => { void revert(); }}>Revert</Button>
          <Button size="sm" hue="mint" icon="Check" onClick={() => { void acceptReview([id]).catch(() => undefined); }}>Accept</Button>
        </span>
      </div>
      {open && !marks && entity && <EntityDiff before={mark.baseline} after={entity} fields={fields} />}
    </div>
  );
}
