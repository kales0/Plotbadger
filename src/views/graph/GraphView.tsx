// Connections: how anything relates to anything. One entry with its surroundings, or the whole story at once.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CollectionKey } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS } from '../../../shared/schema.ts';
import { EntityPicker, NewButton } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { navigate, useRoute } from '../../lib/router.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { Button, EmptyState, Icon, SegmentedControl, Tabs, Toggle, Toolbar, ViewHeader } from '../../ui/index.ts';
import { AroundTab } from './AroundTab.tsx';
import { StoryTab } from './StoryTab.tsx';
import { buildWeb, busiest, reach, storyRank } from './ties.ts';
import type { Via } from './ties.ts';
import './GraphView.css';

type Tab = 'around' | 'story';

const NONE: string[] = [];
const DRAW_LIMIT = 300;
const KINDS: { value: Via; label: string }[] = [
  { value: 'field', label: 'Story details' },
  { value: 'link', label: 'Added links' },
  { value: 'mention', label: 'Mentions in text' },
];
const flip = (list: string[], x: string): string[] => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

export default function GraphView() {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const asked = useRoute().query.focus;
  const [savedTab, setTab] = usePref<Tab>('graph.tab', 'around');
  const tab: Tab = savedTab === 'story' ? 'story' : 'around';
  const [savedFocus, setSavedFocus] = usePref<string>('graph.focus', '');
  const [savedDepth, setDepth] = usePref<number>('graph.depth', 1);
  const depth = savedDepth === 2 || savedDepth === 3 ? savedDepth : 1;
  const [rawTypes, setHideTypes] = usePref<string[]>('graph.hideTypes', NONE);
  const [rawVia, setHideVia] = usePref<string[]>('graph.hideVia', NONE);
  const hideTypes = useMemo(() => asStrings(rawTypes), [rawTypes]);
  const hideVia = useMemo(() => asStrings(rawVia), [rawVia]);
  const [showCut, setShowCut] = usePref('graph.showCut', false);
  const [picked, setPicked] = useState<string | null>(null);

  const keep = [asked, asString(savedFocus)].find((id) => id && index.byId.has(id));
  const web = useMemo(() => buildWeb(index, branch, { showCut, hideVia, keep }), [index, branch, showCut, hideVia, keep]);
  const rank = useMemo(() => storyRank(index, branch), [index, branch]);
  const focus = keep ?? busiest(web);

  // Another view linked here with an entry: show it.
  useEffect(() => { if (asked) { setTab('around'); setSavedFocus(asked); } }, [asked, setTab, setSavedFocus]);

  // The way here. Choosing something already on the path goes back to it.
  const [trail, setTrail] = useState<string[]>([]);
  useEffect(() => {
    if (focus) setTrail((t) => { const at = t.indexOf(focus); return at >= 0 ? t.slice(0, at + 1) : [...t, focus].slice(-9); });
  }, [focus]);

  const go = useCallback((id: string) => { setTab('around'); navigate('graph', undefined, { focus: id }); }, [setTab]);

  const { found, more } = useMemo(() => (focus ? reach(web, focus, depth, hideTypes, DRAW_LIMIT) : { found: new Map(), more: 0 }), [web, focus, depth, hideTypes]);
  const counts = useMemo(() => {
    const ids = tab === 'story' ? web.nodes.keys() : focus ? reach(web, focus, depth, NONE).found.keys() : [];
    const n = new Map<CollectionKey, number>();
    for (const id of ids) {
      const type = web.nodes.get(id)?.type;
      if (type && (tab === 'story' || id !== focus)) n.set(type, (n.get(type) ?? 0) + 1);
    }
    return n;
  }, [web, focus, depth, tab]);
  const types = COLLECTION_KEYS.filter((k) => counts.has(k) || hideTypes.includes(k));
  const cutCount = useMemo(() => [...index.byId.values()].filter((e) => e.status === 'cut').length, [index]);

  const find = useCallback((ids: string[]) => {
    const id = ids[0];
    if (!id) return;
    const type = web.nodes.get(id)?.type;
    if (tab !== 'story' || !type) { go(id); return; }
    if (hideTypes.includes(type)) setHideTypes(hideTypes.filter((x) => x !== type));
    setPicked(id);
  }, [tab, go, web, hideTypes, setHideTypes]);

  if (!focus) {
    return (
      <div className="view">
        <ViewHeader title="Connections" icon="Waypoints" hue="teal" />
        <div className="view-body"><EmptyState icon="Waypoints" hue="teal" title="Nothing to connect yet" actions={<NewButton type="beats" />} /></div>
      </div>
    );
  }

  return (
    <div className="view">
      <ViewHeader
        title="Connections" icon="Waypoints" hue="teal"
        actions={(
          <EntityPicker to="any" value={NONE} allowCreate={false} placement="bottom-end" placeholder="Name" onChange={find}
            trigger={(p) => <button type="button" className="gr-find" {...p}><Icon name="Search" /><span>Find an entry</span></button>} />
        )}
      >
        <Toolbar>
          <Tabs<Tab> label="View" value={tab} onChange={setTab} options={[{ value: 'around', label: 'Around one entry' }, { value: 'story', label: 'Whole story' }]} />
          <span className="spacer" />
          {tab === 'around' && (
            <span className="row gap-2">
              <span className="label">Steps</span>
              <SegmentedControl label="Steps away" value={String(depth)} onChange={(v) => setDepth(Number(v))} options={['1', '2', '3'].map((v) => ({ value: v, label: v }))} />
            </span>
          )}
        </Toolbar>
        <Toolbar>
          {types.map((k) => {
            const def = COLLECTION_BY_KEY[k];
            const on = !hideTypes.includes(k);
            return (
              <button key={k} type="button" className="gr-toggle" data-hue={def.hue} aria-pressed={on} onClick={() => setHideTypes(flip(hideTypes, k))}>
                <Icon name={def.icon} size="sm" />{def.plural}<span className="gr-toggle-n">{counts.get(k) ?? 0}</span>
              </button>
            );
          })}
          {hideTypes.length > 0 && <Button size="sm" variant="ghost" onClick={() => setHideTypes(NONE)}>Show all</Button>}
          <span className="spacer" />
          {KINDS.map((k) => (
            <button key={k.value} type="button" className="gr-toggle is-kind" aria-pressed={!hideVia.includes(k.value)} onClick={() => setHideVia(flip(hideVia, k.value))}>{k.label}</button>
          ))}
          {(cutCount > 0 || showCut) && <Toggle checked={showCut} onChange={setShowCut} label={`Cut entries (${cutCount})`} />}
        </Toolbar>
      </ViewHeader>
      <div className="gr-body">
        {tab === 'around'
          ? <AroundTab web={web} index={index} rank={rank} focus={focus} found={found} more={more} depth={depth} trail={trail} onFocus={go} />
          : <StoryTab web={web} index={index} rank={rank} hideTypes={hideTypes} picked={picked} onPick={setPicked} onCentre={go} />}
      </div>
    </div>
  );
}
