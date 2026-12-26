// The Changes switch in the top bar (lib/changes.ts) and what it adds to a page: the bar at the bottom, and the
// line under a list that says how many of its entries are gone.

import type { JSX } from 'react';
import type { CollectionKey } from '../../shared/types.ts';
import { reviewDeleted, setReviewing, useListedChanges, useMarks, useReviewing } from '../lib/changes.ts';
import { navigate, useRoute } from '../lib/router.ts';
import { acceptReview } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { cx, plural } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import { deletedCount } from '../views/review/changed.ts';
import { reviewText } from './sections.ts';

/** The top bar's "Changes 12" button. Not there while everything has been accepted. */
export function ChangesControl(): JSX.Element | null {
  const { total } = useMarks();
  const on = useReviewing();
  if (!total) return null;
  return (
    <span className={cx('focus-ctl chg-ctl', on && 'is-set')}>
      <button type="button" className="focus-btn" aria-pressed={on} aria-label={`Show changes on every page, ${reviewText(total)}`} {...tipProps(reviewText(total))} onClick={() => setReviewing(!on)}>
        <Icon name="Inbox" /><span className="focus-text">Changes</span><span className="chg-count">{total}</span>
      </button>
    </span>
  );
}

/** At the bottom of a page that lists changed entries: accept those, and only those. */
export function ChangesBar(): JSX.Element | null {
  const on = useReviewing();
  const { view } = useRoute();
  const ids = useListedChanges();
  if (!on || !ids.length || view === 'review') return null;
  const accept = () => { void acceptReview(ids).then(() => toast(`Accepted ${plural(ids.length, 'change')}`, { tone: 'ok', key: 'review' }), () => undefined); };
  return (
    <div className="chg-bar" role="toolbar" aria-label="Changes on this page">
      <span className="strong" role="status">{ids.length} changed on this page</span>
      <Button size="sm" variant="primary" onClick={accept}>Accept these</Button>
      <Button size="sm" variant="ghost" onClick={() => navigate('review')}>Open in Review</Button>
    </div>
  );
}

/** "3 deleted" under a list, while the switch is on. Leads to them on the Review page. */
export function DeletedLine({ types }: { types: readonly CollectionKey[] }): JSX.Element | null {
  const on = useReviewing();
  const marks = useMarks();
  const gone = types.filter((t) => marks.deleted.has(t));
  if (!on || !gone.length) return null;
  return <p className="meta chg-deleted"><button type="button" onClick={() => reviewDeleted(gone)}>{deletedCount(gone, marks)} deleted</button></p>;
}
