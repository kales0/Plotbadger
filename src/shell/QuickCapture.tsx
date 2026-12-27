// "Jot": write an idea down from anywhere without leaving what is on screen.

import { useCallback, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent, KeyboardEvent } from 'react';
import { imageFiles, uploadImages } from '../entity/ImageStrip.tsx';
import { hrefFor, useRoute } from '../lib/router.ts';
import { createEntity, useEntity } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { asString, cx } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { TextArea } from '../ui/Inputs.tsx';
import { Popover, usePopover } from '../ui/Popover.tsx';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';

const NAME_LENGTH = 70;

/** A name for the idea: its first line, cut between words when it is long. */
export function ideaName(text: string): string {
  const line = text.trim().split('\n')[0].trim();
  if (line.length <= NAME_LENGTH) return line;
  const cut = line.slice(0, NAME_LENGTH);
  const space = cut.lastIndexOf(' ');
  return `${(space > NAME_LENGTH / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–—-]+$/, '')}…`;
}

interface Picture { file: File; url: string }
type State = 'idle' | 'saving' | 'saved';

export function QuickCapture() {
  const { open, anchor, trigger, close: hide, show } = usePopover();
  const { sel } = useRoute();
  const [text, setText] = useState('');
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [state, setState] = useState<State>('idle');
  const [over, setOver] = useState(false);
  /** The open entry she chose not to attach. */
  const [apart, setApart] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const subject = useEntity(sel);
  const about = subject && subject.id !== apart ? subject : undefined;

  const close = useCallback(() => { hide(); setApart(null); setState('idle'); setOver(false); }, [hide]);

  const take = (files: File[]) => {
    setPictures((list) => [...list, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    setState('idle');
    box.current?.focus();
  };
  const drop = (picture: Picture) => {
    URL.revokeObjectURL(picture.url);
    setPictures((list) => list.filter((p) => p !== picture));
    box.current?.focus();
  };

  const save = async () => {
    const full = text.trim();
    if (!full && !pictures.length) return;
    const sent = pictures;
    // The box is free for the next idea at once; if saving fails, this one comes back.
    setText('');
    setPictures([]);
    setState('saving');
    try {
      const images = await uploadImages(sent.map((p) => p.file));
      if (images.length < sent.length) throw new Error('A picture could not be added');
      const name = ideaName(full);
      await createEntity('ideas', {
        name, state: 'new',
        ...(full !== name ? { summary: full } : {}),
        ...(about ? { about: [about.id] } : {}),
        ...(images.length ? { images } : {}),
      });
      sent.forEach((p) => URL.revokeObjectURL(p.url));
      setState('saved');
    } catch {
      // The reason has already been shown.
      setText((now) => (now.trim() ? `${full}\n${now}` : full));
      setPictures((now) => [...sent, ...now]);
      setState('idle');
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void save();
  };
  const onPaste = (e: ClipboardEvent) => {
    const files = imageFiles(e.clipboardData);
    // Office apps put a picture of the copied text on the clipboard as well; the text is what was meant.
    if (!files.length || e.clipboardData.types.includes('text/plain')) return;
    e.preventDefault();
    take(files);
  };
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  const onDrop = (e: DragEvent) => {
    setOver(false);
    if (!hasFiles(e)) return;
    e.preventDefault();
    const files = imageFiles(e.dataTransfer);
    if (files.length) take(files);
    else toast('Only images can be added here', { tone: 'error', key: 'jot-drop' });
  };

  return (
    <>
      <Button icon="Lightbulb" className="top-jot" aria-label="Jot down an idea" {...trigger} onClick={() => { if (open) close(); else show(); }}>Jot</Button>
      <Popover open={open} onClose={close} anchor={anchor} placement="bottom-end" width="25rem" label="Jot down an idea">
        <div className={cx('jot', over && 'is-over')} onPaste={onPaste} onDrop={onDrop}
          onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); setOver(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        >
          <TextArea ref={box} autoFocus rows={3} value={text} onChange={(v) => { setText(v); setState((s) => (s === 'saved' ? 'idle' : s)); }} onKeyDown={onKeyDown} aria-label="Idea" placeholder="Write an idea. Enter saves it." />
          {pictures.length > 0 && (
            <div className="row wrap gap-2">
              {pictures.map((p) => (
                <span key={p.url} className="jot-picture">
                  <img src={p.url} alt={p.file.name} draggable={false} />
                  <IconButton icon="X" size="sm" variant="soft" label="Remove image" onClick={() => drop(p)} />
                </span>
              ))}
            </div>
          )}
          {about && (
            <div className="row">
              <Chip hue={COLLECTION_BY_KEY[about.type]?.hue} icon={COLLECTION_BY_KEY[about.type]?.icon} removeLabel="Do not attach it to this entry" onRemove={() => { setApart(about.id); box.current?.focus(); }}>
                about {asString(about.name) || about.id}
              </Chip>
            </div>
          )}
          <div className="row gap-2 meta">
            <span role="status">{state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved to Ideas' : ''}</span>
            <a href={hrefFor('c', 'ideas')} onClick={close}>Open ideas</a>
            <span className="spacer" />
            <Button size="sm" variant="primary" disabled={state === 'saving' || (!text.trim() && !pictures.length)} onClick={() => { void save(); box.current?.focus(); }}>Save</Button>
          </div>
        </div>
      </Popover>
    </>
  );
}
