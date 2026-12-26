import { useCallback, useEffect, useState } from 'react';
import type { SnapshotInfo } from '../../../shared/types.ts';
import { useNow } from '../../lib/hooks.ts';
import { createSnapshot, listSnapshots, useBadger } from '../../lib/store.ts';
import { asString, copyText, errorText, fullDate, plural, timeAgo } from '../../lib/util.ts';
import { Button, EmptyState, IconButton, IconTile, Spinner, TextInput, toast } from '../../ui/index.ts';

async function copyPath(path: string): Promise<void> {
  const ok = await copyText(path);
  toast(ok ? 'Copied the path' : 'Could not reach the clipboard', { tone: ok ? 'ok' : 'error', detail: path, key: 'copy' });
}

export function Snapshots() {
  const projectDir = useBadger((s) => s.projectDir);
  const now = useNow();
  const [list, setList] = useState<SnapshotInfo[] | null>(null);
  const [error, setError] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const found = await listSnapshots();
      setList(Array.isArray(found) ? found : []);
      setError('');
    } catch (e) { setError(errorText(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const take = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await createSnapshot(label.trim() || undefined);
      setLabel('');
      await load();
    } catch { /* the store has shown the error */ } finally { setBusy(false); }
  };

  const sep = projectDir.includes('\\') ? '\\' : '/';
  const folder = [projectDir.replace(/[\\/]+$/, ''), '.badger', 'snapshots'].join(sep);

  return (
    <div className="view-body av-body">
      <div className="av-page">
        <div className="ui-toolbar av-tools">
          <TextInput className="as-label" value={label} onChange={setLabel} onEnter={() => { void take(); }} aria-label="Label" placeholder="Label (optional)" />
          <Button variant="primary" icon="Camera" busy={busy} onClick={() => { void take(); }}>Take a snapshot</Button>
        </div>
        <p className="as-where">
          <span>Snapshots are kept in <span className="mono">{folder}</span></span>
          <IconButton size="sm" icon="Copy" label="Copy path" onClick={() => { void copyPath(folder); }} />
        </p>
        {error && <p className="meta">Could not load the snapshots: {error} <Button size="sm" variant="ghost" onClick={() => { void load(); }}>Try again</Button></p>}
        {!list ? !error && <Spinner /> : !list.length ? <EmptyState icon="Camera" hue="sky" title="No snapshots yet" /> : (
          <ul className="as-list">
            {list.map((s) => (
              <li key={s.name} className="as-row">
                <IconTile icon="Camera" hue="sky" size="sm" />
                <span className="grow">
                  <span className="strong">{asString(s.label).replace(/-/g, ' ') || fullDate(s.at)}</span>
                  <span className="meta as-name">{s.label ? `${fullDate(s.at)} · ` : ''}<span className="mono">{s.name}</span></span>
                </span>
                <span className="meta">{plural(s.files, 'file')}</span>
                <span className="meta as-age">{timeAgo(s.at, now)}</span>
                <IconButton size="sm" icon="Copy" label="Copy the path of this snapshot" onClick={() => { void copyPath(`${folder}${sep}${s.name}`); }} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
