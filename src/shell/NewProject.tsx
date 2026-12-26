import { useState } from 'react';
import { create } from 'zustand';
import { createProject, switchProject } from '../lib/store.ts';
import { Button } from '../ui/Button.tsx';
import { Field, TextInput } from '../ui/Inputs.tsx';
import { Modal } from '../ui/Modal.tsx';

/** Title box + create button; switches to the new project when done. */
export function NewProjectForm({ onDone, cta = 'Create project' }: { onDone?: () => void; cta?: string }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const info = await createProject(title.trim());
      switchProject(info.slug);
      onDone?.();
    } catch { /* the store has shown the error */ } finally { setBusy(false); }
  };
  return (
    <div className="stack">
      <Field label="Title" help="Each project is its own folder of plain files, separate from the app.">
        <TextInput autoFocus value={title} onChange={setTitle} onEnter={() => { void submit(); }} placeholder="A working title is fine" />
      </Field>
      <div className="row"><span className="spacer" /><Button variant="primary" busy={busy} disabled={!title.trim()} onClick={() => { void submit(); }}>{cta}</Button></div>
    </div>
  );
}

const useNewProject = create<{ open: boolean }>(() => ({ open: false }));
export const openNewProject = (): void => useNewProject.setState({ open: true });

export function NewProjectModal() {
  const { open } = useNewProject();
  const close = () => useNewProject.setState({ open: false });
  return <Modal open={open} onClose={close} size="sm" title="New project" icon="FolderPlus" hue="lavender">{open && <NewProjectForm onDone={close} />}</Modal>;
}
