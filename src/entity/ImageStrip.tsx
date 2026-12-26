// Images on an entity: thumbnails, captions, drop / paste / browse / by-address, viewer.

import { useEffect, useRef, useState } from 'react';
import type { ClipboardEvent, DragEvent } from 'react';
import type { ImageRef } from '../../shared/types.ts';
import type { SaveResult } from '../lib/drafts.ts';
import { useRows } from '../lib/drafts.ts';
import { mediaUrl, uploadMedia } from '../lib/store.ts';
import { asRows, asString, cx } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { TextInput } from '../ui/Inputs.tsx';
import { openLightbox } from '../ui/Lightbox.tsx';
import { Popover, usePopover } from '../ui/Popover.tsx';
import { Spinner } from '../ui/Feedback.tsx';
import { toast } from '../lib/toast.ts';
import { MarkdownEditor } from './MarkdownEditor.tsx';

/** Image files in a drop or clipboard payload. */
export function imageFiles(data: DataTransfer | null): File[] {
  return data ? [...data.files].filter((f) => f.type.startsWith('image/')) : [];
}

/** Upload image files and return refs ready to append to Entity.images. Failures are reported as toasts. */
export async function uploadImages(files: File[]): Promise<ImageRef[]> {
  const done = await Promise.all(files.map(async (f, i) => {
    // Pasted screenshots are all called "image.png"; give them a name that can be told apart.
    const name = f.name && f.name !== 'image.png' ? f.name : `pasted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${i ? `-${i}` : ''}.${f.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png'}`;
    try { return { src: await uploadMedia(f, name) }; } catch { return null; }
  }));
  return done.filter((x) => x !== null);
}

export interface ImageStripProps {
  /** Entity.images */
  value: unknown;
  onChange: (images: ImageRef[]) => SaveResult;
  /** Also take images pasted or dropped anywhere inside this element (the entity editor passes itself). */
  dropArea?: HTMLElement | null;
}

/** Thumbnails with captions; add by dropping, pasting, browsing or web address; click opens the viewer. */
export function ImageStrip({ value, onChange, dropArea }: ImageStripProps) {
  const list = useRows(asRows<ImageRef>(value).filter((x) => asString(x.src)), onChange);
  const [busy, setBusy] = useState(0);
  const [over, setOver] = useState(false);
  const [url, setUrl] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const pop = usePopover();

  // Uploads finish later, so they append to whatever the list is by then.
  const latest = useRef(list);
  latest.current = list;
  const append = (images: ImageRef[]) => { if (images.length) void latest.current.set([...latest.current.rows, ...images]); };
  const take = async (files: File[]) => {
    if (!files.length) return;
    setBusy((n) => n + files.length);
    try { append(await uploadImages(files)); } finally { setBusy((n) => n - files.length); }
  };
  const addUrl = (raw: string): boolean => {
    const address = raw.trim();
    if (!/^https?:\/\/\S+$/i.test(address)) { toast('That does not look like an image address', { tone: 'error', key: 'image-url' }); return false; }
    append([{ src: address }]);
    return true;
  };
  const takeRef = useRef(take);
  takeRef.current = take;
  const addUrlRef = useRef(addUrl);
  addUrlRef.current = addUrl;

  const drop = (e: DragEvent | globalThis.DragEvent) => {
    setOver(false);
    const files = imageFiles(e.dataTransfer);
    // A picture dragged out of a web page arrives as its address; ordinary links are left alone.
    const address = e.dataTransfer?.getData('text/uri-list').split('\n')[0].trim() ?? '';
    const isPicture = /\.(png|jpe?g|gif|webp|avif|svg)([?#]|$)/i.test(address) || /<img\b/i.test(e.dataTransfer?.getData('text/html') ?? '');
    const dropped = isPicture ? address : '';
    if (!files.length && !dropped) return;
    e.preventDefault();
    e.stopPropagation();
    if (files.length) void takeRef.current(files);
    else addUrlRef.current(dropped);
  };
  const paste = (e: ClipboardEvent | globalThis.ClipboardEvent) => {
    const files = imageFiles(e.clipboardData);
    // Office apps put a picture of the copied text on the clipboard as well; the text is what was meant.
    if (!files.length || e.clipboardData?.types.includes('text/plain')) return;
    e.preventDefault();
    e.stopPropagation();
    void takeRef.current(files);
  };

  useEffect(() => {
    if (!dropArea) return;
    const canTake = (e: globalThis.DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].some((t) => t === 'Files' || t === 'text/uri-list');
    // An entry opened inside this one takes what is held over it, and has then already claimed the event.
    const onOver = (e: globalThis.DragEvent) => { if (e.defaultPrevented) setOver(false); else if (canTake(e)) { e.preventDefault(); setOver(true); } };
    const onLeave = (e: globalThis.DragEvent) => { if (!dropArea.contains(e.relatedTarget as Node | null)) setOver(false); };
    dropArea.addEventListener('dragover', onOver);
    dropArea.addEventListener('dragleave', onLeave);
    dropArea.addEventListener('drop', drop);
    dropArea.addEventListener('paste', paste);
    return () => {
      dropArea.removeEventListener('dragover', onOver);
      dropArea.removeEventListener('dragleave', onLeave);
      dropArea.removeEventListener('drop', drop);
      dropArea.removeEventListener('paste', paste);
    };
    // drop and paste only reach current state through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropArea]);

  // When a drop area is given, it handles the events for this strip too.
  const own = dropArea ? {} : {
    onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: drop,
    onPaste: paste,
  };
  const empty = list.rows.length === 0;

  return (
    <div className={cx('img-strip', empty && 'is-empty', over && 'is-over')} tabIndex={-1} {...own}>
      {list.rows.map((img, i) => {
        const key = list.keys[i];
        return (
          <figure key={key} className="img-item">
            <button type="button" className="img-thumb" aria-label={`Open image${img.caption ? `: ${img.caption}` : ''}`} onClick={() => openLightbox(list.rows, i)}>
              <img src={mediaUrl(asString(img.src))} alt={asString(img.caption)} loading="lazy" draggable={false} />
            </button>
            <IconButton icon="X" size="sm" variant="soft" label="Remove image" className="img-remove" onClick={() => { void list.remove(i); }} />
            <figcaption>
              <MarkdownEditor singleLine value={img.caption} placeholder="Caption" label="Caption" className="meta"
                onChange={(caption) => list.update(list.at(key), (x) => { const next = { ...x, caption }; if (!caption.trim()) delete (next as ImageRef).caption; return next; })} />
            </figcaption>
          </figure>
        );
      })}
      <div className="img-add">
        {busy > 0 ? <span className="row meta"><Spinner size="sm" /> Adding…</span> : (
          <>
            <Button variant="ghost" size="sm" icon="ImagePlus" onClick={() => input.current?.click()}>Add image</Button>
            <IconButton icon="Link2" size="sm" label="Add by web address" {...pop.trigger} />
            <span className="meta faint img-hint">or drop, or paste</span>
          </>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="22rem" label="Add image by address">
        <div className="row img-url">
          <Icon name="Globe" />
          <TextInput autoFocus value={url} onChange={setUrl} placeholder="https://… image address" aria-label="Image address" onEnter={() => { if (addUrl(url)) { setUrl(''); pop.close(); } }} />
          <Button variant="primary" onClick={() => { if (addUrl(url)) { setUrl(''); pop.close(); } }}>Add</Button>
        </div>
      </Popover>
    </div>
  );
}
