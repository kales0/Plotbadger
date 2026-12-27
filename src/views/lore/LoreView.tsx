// Lore: the facts of the world, read by category, seen as a structure, or worked through as loose ends.

import { useCallback, useMemo, useState } from 'react';
import { NewButton, quickCreate } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { useCollection, useIndex } from '../../lib/store.ts';
import { Badge, Button, EmptyState, SegmentedControl, Toolbar, ViewHeader } from '../../ui/index.ts';
import { LoreList } from './LoreList.tsx';
import { LoreMap } from './LoreMap.tsx';
import { countOpenEnds, LoreWorklist } from './LoreWorklist.tsx';
import { readLore } from './loreModel.ts';
import './LoreView.css';

type Tab = 'list' | 'map' | 'work';

export default function LoreView() {
  const visible = useCollection('lore');
  const index = useIndex();
  const [saved, setTab] = usePref<Tab>('lore.tab', 'list');
  const tab: Tab = saved === 'map' || saved === 'work' ? saved : 'list';
  const [selected, setSelected] = useState<string | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const lore = useMemo(() => readLore(visible, index), [visible, index]);
  const openCount = useMemo(() => countOpenEnds(lore), [lore]);

  const add = useCallback(async (preset: Preset = {}) => {
    const e = await quickCreate('lore', preset);
    if (!e) return;
    if (tab === 'map') setSelected(e.id); else openEntity(e.id);
  }, [tab]);

  if (!lore.facts.length) {
    return (
      <div className="view">
        <ViewHeader title="Lore" icon="BookOpen" hue="sage" />
        <div className="view-body"><EmptyState icon="BookOpen" hue="sage" title={index.byType.lore?.length ? 'No facts in this branch yet' : 'No facts yet'} actions={<NewButton type="lore">Add the first fact</NewButton>} /></div>
      </div>
    );
  }
  return (
    <div className="view">
      <ViewHeader title="Lore" icon="BookOpen" hue="sage" actions={<Button variant="primary" icon="Plus" onClick={() => { void add(); }}>New fact</Button>}>
        <Toolbar>
          <SegmentedControl<Tab> label="Show" value={tab} onChange={setTab} options={[
            { value: 'list', label: 'Facts', icon: 'Rows3' },
            { value: 'map', label: 'How it holds together', icon: 'Waypoints' },
            { value: 'work', label: openCount ? <>Open questions and tensions <Badge>{openCount}</Badge></> : 'Open questions and tensions', icon: 'CircleHelp' },
          ]} />
          {/* The search and filters of the part on show are drawn into this, so they stand on the same row. */}
          <div className="lore-bar" ref={setBar} />
        </Toolbar>
      </ViewHeader>
      {tab === 'list' && <LoreList lore={lore} onAdd={(p) => { void add(p); }} bar={bar} />}
      {tab === 'map' && <LoreMap lore={lore} selected={selected} onSelect={setSelected} bar={bar} />}
      {tab === 'work' && <LoreWorklist lore={lore} />}
    </div>
  );
}
