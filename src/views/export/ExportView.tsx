// Export centre: choose entries on the left, read and take away the resulting text on the right.

import { useDeferredValue, useMemo, useState } from 'react';
import { useNow } from '../../lib/hooks.ts';
import { saveExport, useBadger } from '../../lib/store.ts';
import { copyText, cx, errorText } from '../../lib/util.ts';
import { Button, EmptyState, Field, Section, SegmentedControl, SplitPane, toast, Toggle, ViewHeader } from '../../ui/index.ts';
import { buildExport, describeSelection, exportFileName, today } from './build.ts';
import type { BuildInput, ExportSettings } from './build.ts';
import { Picks, SaveRecipe } from './Picks.tsx';
import { PickTree } from './PickTree.tsx';
import { useRecipes, useSelection } from './useSelection.ts';
import type { SelectionState } from './useSelection.ts';
import './ExportView.css';

const PREVIEW_LIMIT = 400_000;
const DEPTHS: { value: '0' | '1' | '2'; label: string }[] = [{ value: '0', label: 'None' }, { value: '1', label: 'Direct' }, { value: '2', label: 'Two steps' }];
const FORMATS: { value: ExportSettings['format']; label: string }[] = [{ value: 'markdown', label: 'Markdown' }, { value: 'json', label: 'JSON' }];

function Options({ state }: { state: SelectionState }) {
  const { current: { settings }, setSettings, activeBranch } = state;
  return (
    <div className="exp-options">
      <Field inline label="Format"><SegmentedControl label="Format" options={FORMATS} value={settings.format} onChange={(format) => setSettings({ format })} /></Field>
      <Field inline label="Connected entries">
        <SegmentedControl label="Connected entries" options={DEPTHS} value={String(settings.depth) as '0' | '1' | '2'} onChange={(d) => setSettings({ depth: Number(d) as ExportSettings['depth'] })} />
      </Field>
      <div className="exp-toggles">
        <Toggle checked={settings.includeProject} onChange={(includeProject) => setSettings({ includeProject })} label="Project context" />
        <Toggle checked={settings.includeNotes} onChange={(includeNotes) => setSettings({ includeNotes })} label="Notes" />
        {activeBranch && <Toggle checked={settings.branchOnly} onChange={(branchOnly) => setSettings({ branchOnly })} label="Active branch only" />}
        <Toggle checked={settings.includeCut} onChange={(includeCut) => setSettings({ includeCut })} label="Cut entries" />
      </div>
    </div>
  );
}

type Built = { text: string; failed?: undefined } | { text: ''; failed: string };

function build(input: BuildInput): Built {
  if (!input.ids.length) return { text: '' };
  try { return { text: buildExport(input) }; } catch (e) { return { text: '', failed: errorText(e) }; }
}

function download(filename: string, text: string): void {
  const type = filename.endsWith('.json') ? 'application/json' : 'text/markdown';
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Preview({ state }: { state: SelectionState }) {
  const { current, chosen, index, activeBranch } = state;
  const project = useBadger((s) => s.project);
  const slug = useBadger((s) => s.slug);
  const { recipes } = useRecipes();
  const day = today(useNow());
  const [saving, setSaving] = useState(false);

  const input = useMemo<BuildInput>(() => ({ ids: chosen, index, project, settings: current.settings, activeBranch, day }), [chosen, index, project, current.settings, activeBranch, day]);
  // The controls answer at once; the text follows when there is time to write it.
  const settled = useDeferredValue(input);
  const built = useMemo(() => build(settled), [settled]);
  const stale = settled !== input;
  /** The text for the current choice, even if the preview is a moment behind. */
  const fresh = (): string => (stale ? build(input) : built).text;

  const visible = useMemo(() => {
    if (built.text.length <= PREVIEW_LIMIT) return built.text;
    const end = built.text.lastIndexOf('\n', PREVIEW_LIMIT);
    return built.text.slice(0, end > 0 ? end : PREVIEW_LIMIT);
  }, [built.text]);

  if (!chosen.length) return <EmptyState icon="Share2" hue="lilac" title="Nothing selected" />;

  const label = recipes.find((r) => r.id === current.recipe)?.name ?? describeSelection(current.pick, chosen, index, activeBranch);
  const filename = exportFileName(slug, label, current.settings, day);
  const chars = built.text.length;
  const number = (n: number) => n.toLocaleString('en-GB');

  const copy = async () => {
    const ok = await copyText(fresh());
    toast(ok ? 'Copied' : 'Could not copy to the clipboard', { tone: ok ? 'ok' : 'error', key: 'copy' });
  };
  const save = async () => {
    setSaving(true);
    try {
      const path = await saveExport(filename, fresh());
      toast('Saved to the project folder', { tone: 'ok', detail: path, duration: 10_000, action: { label: 'Copy path', run: () => { void copyText(path); } } });
    } catch { /* the store has shown the error */ } finally { setSaving(false); }
  };

  return (
    <div className="exp-preview">
      <header className="exp-bar">
        <div className="exp-file">
          <p className="mono truncate" title={filename}>{filename}</p>
          <p className="meta">{number(chars)} characters, approx. {number(Math.ceil(chars / 4))} tokens</p>
        </div>
        <div className="row wrap gap-2">
          <Button variant="primary" icon="Copy" disabled={!!built.failed} onClick={() => { void copy(); }}>Copy</Button>
          <Button icon="Download" disabled={!!built.failed} onClick={() => download(filename, fresh())}>Download</Button>
          <Button icon="FolderOpen" busy={saving} disabled={!!built.failed} onClick={() => { void save(); }}>Save to project folder</Button>
        </div>
      </header>
      {built.failed && <p className="exp-failed" role="alert">The export could not be written: {built.failed}</p>}
      {visible.length < chars && <p className="exp-note meta">Showing the first {number(visible.length)} characters. Copy, download and save include the rest.</p>}
      {!built.failed && <pre className={cx('exp-text mono', stale && 'is-stale')} tabIndex={0} aria-label="Export preview">{visible}</pre>}
    </div>
  );
}

export default function ExportView() {
  const state = useSelection();
  return (
    <div className="view">
      <ViewHeader title="Export" icon="Share2" hue="lilac" />
      <SplitPane
        side="left" prefKey="export" defaultWidth={28} min={20} max={48}
        panel={(
          <div className="exp-panel">
            <div className="exp-choose">
              <Section title="Quick picks" collapsible prefKey="export.picks" actions={state.chosen.length > 0 ? <SaveRecipe state={state} /> : undefined}><Picks state={state} /></Section>
              <Section title="Pick exactly" collapsible prefKey="export.exact"><PickTree state={state} /></Section>
            </div>
            <Options state={state} />
          </div>
        )}
      >
        <Preview state={state} />
      </SplitPane>
    </div>
  );
}
