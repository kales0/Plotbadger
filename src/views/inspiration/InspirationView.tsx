// Reference works, the mood board, and saved links and notes.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { useCollection } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { Badge, Button, SegmentedControl, Toolbar, ViewHeader } from '../../ui/index.ts';
import { BoardTab } from './BoardTab.tsx';
import { LinksTab } from './LinksTab.tsx';
import { chooseImages, imagesOf, isWork, useImports } from './parts.ts';
import { AddWork, WorksTab } from './WorksTab.tsx';
import './InspirationView.css';

type Tab = 'works' | 'board' | 'links';

const counted = (label: string, n: number): ReactNode => <>{label} <Badge>{n}</Badge></>;

export default function InspirationView() {
  const all = useCollection('inspirations');
  const [savedTab, setTab] = usePref<Tab>('insp.tab', 'works');
  const tab: Tab = savedTab === 'board' || savedTab === 'links' ? savedTab : 'works';
  const imports = useImports();
  const [adding, setAdding] = useState<string | null>(null);
  const [opened, setOpened] = useState<string[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);

  const works = useMemo(() => all.filter(isWork), [all]);
  const links = useMemo(() => all.filter((e) => e.kind === 'link' || e.kind === 'note'), [all]);
  const images = useMemo(() => new Set(all.filter((e) => e.status !== 'cut').flatMap((e) => imagesOf(e).map((x) => x.src))).size, [all]);

  const add = useCallback((kind?: string) => setAdding(kind || 'film'), []);
  const added = (e: Entity | null) => {
    setAdding(null);
    if (!e) return;
    setOpened((ids) => [...ids, e.id]);
    setFresh(e.id);
  };
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => {
      const row = document.querySelector(`[data-insp="${CSS.escape(fresh)}"]`);
      if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      else openEntity(fresh); // the current filters hide it from the list
      setFresh(null);
    }, 260);
    return () => clearTimeout(t);
  }, [fresh]);

  return (
    <div className="view">
      <ViewHeader title="Inspiration" icon="Lightbulb" hue="butter" actions={(
        tab === 'works' ? <Button variant="primary" icon="Plus" onClick={() => add()}>Add work</Button>
          : tab === 'board' ? <Button variant="primary" icon="ImagePlus" onClick={() => chooseImages(imports.take)}>Add images</Button> : undefined
      )}>
        <Toolbar>
          <SegmentedControl<Tab> label="Show" value={tab} onChange={setTab} options={[
            { value: 'works', label: counted('Works', works.length), icon: 'BookOpen' },
            { value: 'board', label: counted('Board', images), icon: 'Images' },
            { value: 'links', label: counted('Links & notes', links.length), icon: 'Link2' },
          ]} />
          {/* The search and filters of the part on show are drawn into this, so they stand on the same row. */}
          <div className="insp-bar" ref={setBar} />
        </Toolbar>
      </ViewHeader>
      {tab === 'board' ? <BoardTab imports={imports} bar={bar} /> : (
        <div className="view-body">
          {tab === 'works' ? <WorksTab works={works} onAdd={add} opened={opened} onOpened={setOpened} bar={bar} /> : <LinksTab entries={links} bar={bar} />}
        </div>
      )}
      {adding !== null && <AddWork key={asString(adding)} kind={adding} onDone={added} />}
    </div>
  );
}
