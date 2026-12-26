// Scripts (#/<slug>/scripts/<script>): written lines, in story order on the left, one page on the right.

import { useEffect, useMemo } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { EntitySheet, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate, openEntity, useRoute } from '../../lib/router.ts';
import { deleteEntity, patchEntity, useCollection, useBadger } from '../../lib/store.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { Button, EmptyState, IconButton, Menu, SegmentedControl, SplitPane, ViewHeader } from '../../ui/index.ts';
import { RefChip } from '../dialogue/RefChips.tsx';
import { measure } from './lines.ts';
import { ReadPage } from './ReadPage.tsx';
import { ScriptList, startScript } from './ScriptList.tsx';
import { ScriptPage } from './ScriptPage.tsx';
import './ScriptsView.css';

type Mode = 'write' | 'read';
/** Fields the page already shows, left out of the rest of the entry. */
const SHOWN = ['name', 'status', 'beat', 'location', 'lines'];
const BEATS: CollectionKey[] = ['beats'];
const PLACES: CollectionKey[] = ['locations'];

function Script({ script }: { script: Entity }) {
  const { id } = script;
  const flash = useFlash(id);
  const [saved, setMode] = usePref<Mode>('scr.mode', 'write');
  const mode: Mode = saved === 'read' ? 'read' : 'write';
  const [more, setMore] = usePref('scr.more', false);
  const size = useMemo(() => measure(script.lines), [script.lines]);
  const set = (key: string) => (value: unknown) => { patchEntity(id, { [key]: value || null }).catch(() => undefined); };
  const beat = asString(script.beat);
  const place = asString(script.location);
  return (
    <div className="scr-doc">
      <header className={cx('scr-head', flash && 'flash')}>
        <div className="scr-head-row">
          <div className="scr-head-name">
            <MarkdownEditor singleLine value={script.name} className="title" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} />
          </div>
          <ReviewDot id={id} />
          <StatusSelect status={script.status} onChange={set('status')} />
          <span className="spacer" />
          <SegmentedControl<Mode> label="Show as" value={mode} onChange={setMode} options={[{ value: 'write', label: 'Write', icon: 'PenLine' }, { value: 'read', label: 'Read', icon: 'BookOpen' }]} />
          <IconButton icon={more ? 'ChevronUp' : 'ChevronDown'} label={more ? 'Show less' : 'Show more about this script'} aria-expanded={more} onClick={() => setMore(!more)} />
          <Menu
            label="Script" placement="bottom-end"
            items={[
              { label: 'Open in panel', icon: 'PanelRight', onSelect: () => openEntity(id) },
              'divider',
              { label: 'Delete script', icon: 'Trash2', danger: true, onSelect: () => { navigate('scripts'); void deleteEntity(id).catch(() => undefined); } },
            ]}
            trigger={(p) => <IconButton icon="Ellipsis" label="More" {...p} />}
          />
        </div>
        <div className="scr-where">
          <RefChip to={BEATS} value={beat} add="Beat" onChange={set('beat')} />
          <RefChip to={PLACES} value={place} add="Where" onChange={set('location')} />
          <span className="spacer" />
          <span className="meta">{plural(size.lines, 'line')} · {plural(size.words, 'word')}</span>
        </div>
        <Slide open={more}><div className="scr-more"><EntitySheet id={id} omit={SHOWN} dense /></div></Slide>
      </header>
      <div className="scr-scroll">
        {mode === 'read' ? <ReadPage lines={script.lines} /> : <ScriptPage id={id} lines={script.lines} />}
      </div>
    </div>
  );
}

export default function ScriptsView() {
  const { arg } = useRoute();
  const scripts = useCollection('scripts');
  const total = useBadger((s) => s.index.byType.scripts?.length ?? 0);
  const linked = useBadger((s) => (arg ? s.entities[arg] : undefined));
  const [last, setLast] = usePref<string | null>('scr.last', null);
  const current = (linked?.type === 'scripts' ? linked : undefined)
    ?? scripts.find((s) => s.id === last) ?? scripts.find((s) => s.status !== 'cut') ?? scripts[0];
  const id = current?.id;
  useEffect(() => { if (id && id !== last) setLast(id); }, [id, last, setLast]);
  const add = <Button variant="primary" icon="Plus" onClick={() => { void startScript(); }}>New script</Button>;

  return (
    <div className="view">
      <ViewHeader title="Scripts" icon="ScrollText" hue="sand" actions={current ? add : undefined} />
      {current ? (
        <div className="scr-split">
          <SplitPane side="left" prefKey="scr-list" defaultWidth={20} min={15} max={34} panel={<ScriptList scripts={scripts} selected={current.id} />}>
            <Script key={current.id} script={current} />
          </SplitPane>
        </div>
      ) : (
        <div className="view-body"><EmptyState icon="ScrollText" hue="sand" title={total ? 'No scripts in this branch' : 'No scripts yet'} actions={add} /></div>
      )}
    </div>
  );
}
