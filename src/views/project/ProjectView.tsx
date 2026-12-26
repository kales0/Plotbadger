// The project bible: what this story is, what it must respect, and how agents should work on it.

import type { ReactNode } from 'react';
import type { Project } from '../../../shared/types.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { FieldEditor, MarkdownEditor, ObjectsEditor } from '../../entity/index.ts';
import { patchProject, useBadger } from '../../lib/store.ts';
import { actorLabel, fullDate, timeAgo } from '../../lib/util.ts';
import { Card, Section, ViewHeader } from '../../ui/index.ts';

const NAMED: FieldDef[] = [{ key: 'name', label: 'Name', type: 'text' }, { key: 'text', label: 'Meaning', type: 'longtext' }];
const PILLARS: FieldDef = { key: 'pillars', label: 'Pillars', type: 'objects', fields: NAMED };
const CONSTRAINTS: FieldDef = { key: 'constraints', label: 'Constraints', type: 'objects', fields: NAMED };

const save = (key: keyof Project) => (value: unknown): Promise<unknown> =>
  patchProject({ [key]: value === undefined || value === '' || (Array.isArray(value) && value.length === 0) ? null : value });

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return <div className="stack gap-1"><span className="label">{label}</span>{children}</div>;
}

function Text({ field, label, placeholder, long }: { field: keyof Project; label: string; placeholder: string; long?: boolean }) {
  const value = useBadger((s) => s.project[field]);
  return <Labelled label={label}><FieldEditor def={{ key: field, label, type: long ? 'longtext' : 'text' }} value={value} onChange={save(field)} placeholder={placeholder} /></Labelled>;
}

export default function ProjectView() {
  const project = useBadger((s) => s.project);
  return (
    <div className="view">
      <ViewHeader title="Project bible" icon="BookMarked" hue="peach"
        actions={project.updatedAt ? <span className="meta" title={fullDate(project.updatedAt)}>Edited {timeAgo(project.updatedAt)} by {actorLabel(project.updatedBy)}</span> : undefined} />
      <div className="view-body">
        <div className="view-narrow proj">
          <Card hue="peach">
            <div className="stack">
              <div className="proj-title">
                <MarkdownEditor singleLine value={project.title} className="head" label="Title" placeholder="Title" onChange={(v) => (v.trim() ? save('title')(v.trim()) : undefined)} />
                <MarkdownEditor singleLine value={project.tagline} className="muted" label="Tagline" placeholder="A tagline" onChange={save('tagline')} />
              </div>
              <Text field="logline" label="Logline" placeholder="The whole story in one or two sentences: who, what they want, what stands in the way." long />
              <div className="proj-facts">
                <Text field="year" label="Year" placeholder="When it takes place" />
                <Text field="tone" label="Tone" placeholder="How it should feel" />
                <Text field="audience" label="Audience" placeholder="Who it is for" />
              </div>
            </div>
          </Card>
          <Card>
            <Section title="Premise" icon="Sprout" hue="butter"><FieldEditor def={{ key: 'premise', label: 'Premise', type: 'longtext' }} value={project.premise} onChange={save('premise')} placeholder="What is the situation, and why does it have to break?" /></Section>
          </Card>
          <Card>
            <Section title="Setting" icon="Globe" hue="mint"><FieldEditor def={{ key: 'setting', label: 'Setting', type: 'longtext' }} value={project.setting} onChange={save('setting')} placeholder="The world in broad strokes. Single facts belong in Lore." /></Section>
          </Card>
          <Card>
            <Section title="Creative pillars" icon="Landmark" hue="lavender" count={project.pillars?.length}>
              <p className="meta">The few things that must stay true whatever else changes.</p>
              <ObjectsEditor def={PILLARS} value={project.pillars} onChange={save('pillars')} addLabel="Add pillar" />
            </Section>
          </Card>
          <Card>
            <Section title="Constraints" icon="Lock" hue="coral" count={project.constraints?.length}>
              <p className="meta">Limits from production, art or design that every idea has to fit.</p>
              <ObjectsEditor def={CONSTRAINTS} value={project.constraints} onChange={save('constraints')} addLabel="Add constraint" />
            </Section>
          </Card>
          <Card>
            <Section title="Guidance for agents" icon="Bot" hue="teal" count={project.guidance?.length}>
              <p className="meta">Standing rules for any agent that works on this story.</p>
              <FieldEditor def={{ key: 'guidance', label: 'Guidance', type: 'list' }} value={project.guidance} onChange={save('guidance')} placeholder="Add a rule, such as: ask before changing anything locked" />
            </Section>
          </Card>
        </div>
      </div>
    </div>
  );
}
