// The story itself as text: acts and beats in telling order, every piece editable where it stands.

import { memo, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { Beat, CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { orderedBeats } from '../../../shared/access.ts';
import { inBranch } from '../../../shared/graph.ts';
import { EntityActions, EntitySheet, MarkdownEditor, quickCreate, ReviewDot, Slide, useFlash } from '../../entity/index.ts';
import { useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { useReorder } from '../../lib/reorder.ts';
import { getPref, setPref, usePref } from '../../lib/prefs.ts';
import { openEntity, useRoute } from '../../lib/router.ts';
import { patchEntity, useEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asNumber, asString, asStrings, cx, plural } from '../../lib/util.ts';
import { Button, Chip, Icon, IconButton, OptionSelect, Section } from '../../ui/index.ts';
import { looseEntries } from '../../story/loose.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import type { StoryAct, StoryModel } from '../../story/storyModel.ts';
import { EntryRow, useOpenSet } from './inplace.tsx';

type OpenSet = ReturnType<typeof useOpenSet>;

/** Above the sheet already, or plain from where the beat stands. */
const BEAT_OMIT = ['name', 'summary', 'weight', 'act', 'order', 'story'];
const MOMENT_OMIT = ['name', 'summary', 'parent', 'act', 'order', 'story'];
/** The act's own line, and its texts as far as they are written: an empty one is offered by the sheet. */
const ACT_TEXTS = ['summary', 'question', 'opensWith', 'endsWith'];
const NO_MOMENTS: Moments = new Map();
const NOTHING: Entity[] = [];
const NO_KEYS: string[] = [];
const TYPES: CollectionKey[] = ['acts', 'beats'];
const WEIGHTS = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')?.options ?? [];
const save = (id: string, key: string) => (text: string) => patchEntity(id, { [key]: text.trim() ? text : null });
const rename = (id: string) => (text: string) => (text.trim() ? patchEntity(id, { name: text.trim() }) : undefined);

export const beatAnchor = (id: string): string => `dash-${id}`;

/** Under this key the section remembers whether it is folded, and under the second one `Section` itself stores it. */
const STORY_SECTION = 'dash.story';
export const STORY_FOLD = `section.${STORY_SECTION}`;
/** The acts that are folded, by id ('-' for the beats in no act). */
export const ACTS_CLOSED = 'dash.actsClosed';
/** With more acts than this they start folded, all but one: written out, that many acts push everything else off the page. */
const MANY_ACTS = 5;
/** Set once the list of folded acts has been looked over for a long story, see below. */
const FOLD_RULE = 'dash.actsFoldRule';

/** beat id -> the beats that are moments inside it, in order. */
type Moments = Map<string, string[]>;

/** Number the beats in this order, keeping the numbers already in use when they fit. */
function applyOrder(ids: string[]): void {
  const { entities } = useBadger.getState();
  const used = ids.map((id) => asNumber(entities[id]?.order)).filter((n): n is number => n !== undefined).sort((a, b) => a - b);
  const reusable = used.length === ids.length && used.every((n, i) => i === 0 || n > used[i - 1]);
  ids.forEach((id, i) => {
    const order = reusable ? used[i] : i + 1;
    if (entities[id]?.order !== order) void patchEntity(id, { order }).catch(() => undefined);
  });
}

/** Ask for a name and put the new beat into `siblings` at `at`. */
async function addBeat(siblings: string[], at: number, act: string, near?: Entity): Promise<void> {
  const e = await quickCreate('beats', { ...(act ? { act } : {}), ...(near?.branches?.length ? { branches: near.branches } : {}) });
  if (e) applyOrder([...siblings.slice(0, at), e.id, ...siblings.slice(at)]);
}

const Moment = memo(function Moment({ id, moments, focus }: { id: string; moments: Moments; focus: StoryFocus | null }) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const [open, setOpen] = useState(false);
  if (!e) return null;
  const inside = moments.get(id);
  const faded = focus?.level(id) === 'out';
  return (
    <li className={cx('dash-moment', faded && 'is-unfocused', flash && 'flash')}>
      <div className="row gap-2">
        <div className="grow"><MarkdownEditor singleLine value={e.name} className="strong" label="Name" onChange={rename(id)} /></div>
        <EntityActions id={id} className="inp-quiet is-over" />
        <ReviewDot id={id} />
        <IconButton size="sm" icon="PanelRight" label="Open in panel" className="inp-quiet" onClick={() => openEntity(id)} />
        <button type="button" className="inp-twist inp-quiet" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${asString(e.name) || id}`} onClick={() => setOpen(!open)}><Icon name="ChevronRight" size="sm" /></button>
      </div>
      <MarkdownEditor value={e.summary} label="Summary" placeholder="Add a summary" onChange={save(id, 'summary')} />
      <Slide open={open}><div className="dash-beat-body"><EntitySheet id={id} omit={MOMENT_OMIT} dense /></div></Slide>
      {inside && <ul className="dash-moments">{inside.map((x) => <Moment key={x} id={x} moments={moments} focus={faded ? null : focus} />)}</ul>}
    </li>
  );
});

function BeatText({ id, act, siblings, at, moments, open, onToggle, selected, focus, drag }: {
  id: string; act: string; siblings: string[]; at: number; moments: Moments; focus: StoryFocus | null; open: boolean; onToggle: (id: string) => void; selected: boolean; drag: ReturnType<typeof useReorder>;
}) {
  const e = useEntity(id);
  const flash = useFlash(id);
  if (!e) return null;
  const weight = asString(e.weight);
  const inside = moments.get(id);
  const name = asString(e.name) || id;
  const faded = focus?.level(id) === 'out';
  return (
    <li id={beatAnchor(id)} className={cx('dash-beat', `is-${weight || 'major'}`, faded && 'is-unfocused', selected && 'is-selected')} data-hue={weight === 'gap' ? 'butter' : 'lavender'} {...drag.row(at)}>
      <span className="dash-dot" />
      <div className={cx('dash-beat-main', flash && 'flash')}>
        <div className="row gap-2 inp-line dash-beat-line">
          <div className="dash-beat-name"><MarkdownEditor singleLine value={e.name} className="title" label="Name" onChange={rename(id)} /></div>
          <ReviewDot id={id} />
          <span className={cx('row', weight !== 'core' && weight !== 'gap' && 'inp-quiet')}>
            <OptionSelect label="Weight" placeholder="Weight" value={weight || undefined} options={WEIGHTS} onChange={(v) => { void patchEntity(id, { weight: v ?? null }).catch(() => undefined); }} />
          </span>
          <span className="spacer" />
          <span className="row gap-1 inp-quiet">
            <EntityActions id={id} />
            {siblings.length > 1 && <button type="button" className="dash-grip" {...drag.handle(at)}><Icon name="GripVertical" size="sm" /></button>}
            <IconButton size="sm" icon="Plus" label="Add a beat after this one" onClick={() => { void addBeat(siblings, at + 1, act, e); }} />
            <IconButton size="sm" icon="PanelRight" label="Open in panel" onClick={() => openEntity(id)} />
          </span>
          <button type="button" className="inp-twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`} onClick={() => onToggle(id)}><Icon name="ChevronRight" size="sm" /></button>
        </div>
        <MarkdownEditor value={e.summary} label="Summary" placeholder="Add a summary" onChange={save(id, 'summary')} />
        {inside && <ul className="dash-moments">{inside.map((x) => <Moment key={x} id={x} moments={moments} focus={faded ? null : focus} />)}</ul>}
        <Slide open={open}><div className="dash-beat-body"><EntitySheet id={id} omit={BEAT_OMIT} dense /></div></Slide>
      </div>
    </li>
  );
}

const holdsFocus = (act: StoryAct, focus: StoryFocus, others: Entity[] = NOTHING): boolean => (!!act.id && focus.level(act.id) === 'in') || act.beats.some((b) => focus.level(b.id) !== 'out')
  || (focus.changes && others.some((x) => focus.level(x.id) !== 'out'));

function Fact({ e, field, label }: { e: Entity; field: string; label: string }) {
  if (!asString(e[field]).trim()) return null;
  return <div className="inp-fact"><span className="sheet-label">{label}</span><MarkdownEditor value={e[field]} label={label} onChange={save(e.id, field)} /></div>;
}

/**
 * The acts that are folded for as long as she has not folded or opened one herself: none in a short story, and in a
 * long one every act but those in focus, or else the first. Her own choice is stored and wins from then on.
 */
export function useActsFoldedAtFirst(model: StoryModel): string[] {
  const story = useStoryFocus();
  const { slug } = useRoute();
  const many = model.acts.filter((a) => a.id).length > MANY_ACTS;
  // Before long stories started folded, folding an act and opening it again left an empty list behind. That is not
  // a choice of hers, so it is taken back once, before the page is drawn. A list with acts in it is hers and stays.
  useLayoutEffect(() => {
    if (!many || getPref<number>(FOLD_RULE, 0) >= 1) return;
    if (!asStrings(getPref<string[]>(ACTS_CLOSED, NO_KEYS)).length) setPref(ACTS_CLOSED, undefined);
    setPref(FOLD_RULE, 1);
  }, [many, slug]);
  const keys = useMemo(() => {
    if (!many) return '';
    const held = story.active ? model.acts.filter((a) => holdsFocus(a, story)) : [];
    const open = held.length ? held : model.acts.slice(0, 1);
    return model.acts.filter((a) => !open.includes(a)).map((a) => a.id || '-').join('|');
  }, [many, model, story]);
  // The same array until the list itself changes: it is the fallback of a stored preference.
  return useMemo(() => (keys ? keys.split('|') : NO_KEYS), [keys]);
}

/** Fading an act fades all of it; what is inside a faded part is not faded a second time (`focus` is then null). */
function ActText({ act, others, openOthers, moments, open, onToggle, beats, selected, focus }: {
  /** What is in the act without a beat. */
  others: Entity[]; openOthers: OpenSet;
  act: StoryAct; focus: StoryFocus; moments: Moments; open: boolean; onToggle: (id: string) => void; beats: OpenSet; selected?: string;
}) {
  const e = useEntity(act.id || undefined);
  const flash = useFlash(act.id || undefined);
  const [whole, setWhole] = useState(false);
  const written = ACT_TEXTS.filter((key) => asString(e?.[key]).trim()).join('|');
  const omit = useMemo(() => ['name', 'order', 'story', ...written.split('|')], [written]);
  const listed = useMemo(() => [...act.beats.flatMap((b) => [b.id, ...(moments.get(b.id) ?? [])]), ...others.map((x) => x.id)], [act, moments, others]);
  const siblings = act.beats.map((b) => b.id);
  const drag = useReorder((from, to) => {
    const next = [...siblings];
    next.splice(to, 0, ...next.splice(from, 1));
    applyOrder(next);
  }, siblings.length);
  const faded = focus.active && !holdsFocus(act, focus, others);
  return (
    <section className={cx('dash-act', faded && 'is-unfocused')}>
      <header className={cx('inp-line dash-act-line', flash && 'flash')}>
        <button type="button" className="inp-twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${act.name}`} onClick={() => onToggle(act.id || '-')}><Icon name="ChevronRight" size="sm" /></button>
        <div className="dash-act-name">
          {e ? <MarkdownEditor singleLine value={e.name} className="head" label="Act name" onChange={rename(e.id)} /> : <span className="head">{act.name}</span>}
        </div>
        {e && <ReviewDot id={e.id} />}
        {!open && <span className="meta truncate grow">{act.beats.length ? act.beats.map((b) => b.name).join(', ') : 'No beats'}</span>}
        {open && e && <IconButton size="sm" icon={whole ? 'ChevronUp' : 'ChevronDown'} label={whole ? 'Show less' : 'Show more about this act'} aria-expanded={whole} className="inp-quiet" onClick={() => setWhole(!whole)} />}
        {open && <span className="spacer" />}
        {e && <EntityActions id={e.id} className="inp-quiet is-over" />}
        <span className="meta">{plural(act.beats.length, 'beat')}{others.length > 0 && ` · ${others.length} not on a beat`}</span>
        {e && <IconButton size="sm" icon="PanelRight" label="Open in panel" className="inp-quiet" onClick={() => openEntity(e.id)} />}
      </header>
      <Slide open={open}>
        <div className="dash-act-body">
          {e && <Slide open={whole}><div className="dash-beat-body"><EntitySheet id={e.id} omit={omit} listed={listed} dense /></div></Slide>}
          {e && asString(e.summary).trim() && <MarkdownEditor value={e.summary} label="Summary" onChange={save(e.id, 'summary')} />}
          {e && <Fact e={e} field="question" label="Dramatic question" />}
          {e && <Fact e={e} field="opensWith" label="Opens with" />}
          <ol className="dash-beats">
            {siblings.map((id, i) => (
              <BeatText key={id} id={id} at={i} act={act.id} siblings={siblings} moments={moments} open={beats.isOpen(id)} onToggle={beats.toggle} selected={id === selected} focus={faded ? null : focus} drag={drag} />
            ))}
          </ol>
          <Button variant="ghost" size="sm" icon="Plus" className="dash-add" onClick={() => { void addBeat(siblings, siblings.length, act.id, e); }}>Add beat</Button>
          {others.length > 0 && (
            <div>
              <h3 className="meta dash-also">In this act, not on a beat</h3>
              <ul className="inp-list">
                {others.map((x) => (
                  <EntryRow key={x.id} id={x.id} open={openOthers.isOpen(x.id)} onToggle={openOthers.toggle} faded={!faded && focus.level(x.id) === 'out'}>
                    <Chip hue={COLLECTION_BY_KEY[x.type].hue}>{COLLECTION_BY_KEY[x.type].singular}</Chip>
                  </EntryRow>
                ))}
              </ul>
            </div>
          )}
          {e && <Fact e={e} field="endsWith" label="Ends with" />}
        </div>
      </Slide>
    </section>
  );
}

export function StoryText({ model, closedActs, beats, selected }: { model: StoryModel; closedActs: OpenSet; beats: OpenSet; selected?: string }) {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const moments = useMemo(() => {
    const map: Moments = new Map();
    for (const b of orderedBeats(index, activeBranch) as Beat[]) {
      if (model.topOf.get(b.id) === b.id) continue;
      const parent = asString(b.parent);
      map.set(parent, [...(map.get(parent) ?? []), b.id]);
    }
    return map.size ? map : NO_MOMENTS;
  }, [index, activeBranch, model]);

  const others = useMemo(() => new Map([...looseEntries(index, activeBranch).byAct].map(([act, list]) => [act, list.filter((e) => e.status !== 'cut' && inBranch(e, activeBranch, index))])), [index, activeBranch]);
  const openOthers = useOpenSet('dash.othersOpen');
  const [unfolded] = usePref<boolean | null>(STORY_FOLD, null);

  // Picking a focus opens the act it is in; closing that act again afterwards is up to her.
  const focus = useViewFocus();
  const story = useStoryFocus();
  const focused = story.active ? model.acts.filter((a) => holdsFocus(a, story)).map((a) => a.id || '-').join('|') : '';
  const { toggle, isOpen } = closedActs;
  useEffect(() => {
    for (const key of focused.split('|')) if (key && isOpen(key)) toggle(key);
    // Only a change of focus opens an act.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  const actKeys = model.acts.map((a) => a.id || '-');
  const allClosed = actKeys.length > 0 && actKeys.every(closedActs.isOpen);
  const beatIds = model.acts.flatMap((a) => a.beats.map((b) => b.id));
  const detailed = beatIds.length > 0 && beatIds.every(beats.isOpen);
  const addAct = () => {
    const orders = model.acts.map((a) => asNumber(index.byId.get(a.id)?.order) ?? 0);
    void quickCreate('acts', { order: Math.max(0, ...orders) + 1 });
  };

  return (
    <Section
      title="The story" icon="BookOpen" hue="lavender" collapsible prefKey={STORY_SECTION}
      // Folded away, there is nothing for these to act on.
      actions={unfolded !== false && (
        <>
          {beatIds.length > 0 && !allClosed && <Button size="sm" variant="ghost" onClick={() => beats.setAll(detailed ? [] : beatIds)}>{detailed ? 'Hide beat details' : 'Show beat details'}</Button>}
          {actKeys.length > 1 && <Button size="sm" variant="ghost" onClick={() => closedActs.setAll(allClosed ? [] : actKeys)}>{allClosed ? 'Expand all' : 'Collapse all'}</Button>}
        </>
      )}
    >
      <div className="dash-story">
        {model.acts.map((a) => (
          <ActText key={a.id || '-'} act={a} others={others.get(a.id) ?? NOTHING} openOthers={openOthers} moments={moments} open={!closedActs.isOpen(a.id || '-')} onToggle={closedActs.toggle} beats={beats} selected={selected} focus={focus} />
        ))}
        <Button variant="ghost" size="sm" icon="Plus" className="dash-add" onClick={addAct}>Add act</Button>
        <DeletedLine types={TYPES} />
      </div>
    </Section>
  );
}
