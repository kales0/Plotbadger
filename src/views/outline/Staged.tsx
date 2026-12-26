// What stands between dragging and saving: the bar that applies the moves, and the question on leaving without having done so.

import { Button, Modal } from '../../ui/index.ts';
import { plural } from '../../lib/util.ts';

export function StagedBar({ count, busy, onApply, onReset }: { count: number; busy: boolean; onApply: () => void; onReset: () => void }) {
  return (
    <div className="ol-staged" role="toolbar" aria-label="Changes not applied">
      <span className="strong" role="status">{plural(count, 'change')} not applied</span>
      <Button size="sm" variant="primary" busy={busy} onClick={onApply}>Apply</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={onReset}>Reset</Button>
    </div>
  );
}

export function LeaveDialog({ count, busy, onApply, onDiscard, onStay }: { count: number; busy: boolean; onApply: () => void; onDiscard: () => void; onStay: () => void }) {
  return (
    <Modal open size="sm" onClose={onStay} title="Leave the Flow page?" footer={(
      <>
        <Button variant="ghost" disabled={busy} onClick={onStay}>Stay</Button>
        <Button disabled={busy} onClick={onDiscard}>Discard and leave</Button>
        <Button variant="primary" busy={busy} data-autofocus onClick={onApply}>Apply and leave</Button>
      </>
    )}>
      <div className="muted">{plural(count, 'change')} on the Flow page {count === 1 ? 'is' : 'are'} not applied.</div>
    </Modal>
  );
}
