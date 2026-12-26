import { useMemo, useState } from 'react';
import type { ActivityEntry } from '../../shared/types.ts';
import { EntityLink } from '../entity/EntityChip.tsx';
import { useNow } from '../lib/hooks.ts';
import { navigate } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { actorLabel, isAgent, timeAgo } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';

const WINDOW_MS = 30 * 60_000;
const VERBS: Record<ActivityEntry['op'], string> = { create: 'created', update: 'updated', delete: 'deleted', restore: 'restored', project: 'updated the project' };

/** Thin strip with the latest agent changes. Shows only while agents have been active recently. */
export function ActivityTicker() {
  const activity = useBadger((s) => s.activity);
  const now = useNow(30_000);
  const [hiddenBefore, setHiddenBefore] = useState('');
  const latest = useMemo(() => {
    const seen = new Set<string>();
    return activity
      .filter((a) => isAgent(a.by) && a.at > hiddenBefore && now - Date.parse(a.at) < WINDOW_MS)
      .filter((a) => !seen.has(a.id) && seen.add(a.id))
      .slice(0, 3);
  }, [activity, now, hiddenBefore]);
  if (!latest.length) return null;
  return (
    <div className="ticker meta" aria-label="Latest changes by agents">
      <Icon name="Bot" size="sm" className="hue-ink" />
      {latest.map((a) => (
        <span key={a.entryId} className="ticker-item truncate">
          {actorLabel(a.by)} {VERBS[a.op] ?? a.op}{' '}
          {a.op === 'project' ? null : a.op === 'delete' ? <span className="strong">{a.name ?? a.id}</span> : <EntityLink id={a.id}>{a.name}</EntityLink>}
          <span className="faint"> {timeAgo(a.at, now)}</span>
        </span>
      ))}
      <span className="spacer" />
      <Button size="sm" variant="ghost" onClick={() => navigate('activity')}>All activity</Button>
      <IconButton size="sm" icon="X" label="Hide until the next change" onClick={() => setHiddenBefore(latest[0].at)} />
    </div>
  );
}
