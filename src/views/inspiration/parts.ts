// Reading inspiration entries, and turning dropped files and pasted addresses into new ones.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Entity, ImageRef } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef, FieldOption } from '../../../shared/schema.ts';
import { useFieldOptions } from '../../entity/index.ts';
import { openEntity } from '../../lib/router.ts';
import { createEntity, patchEntity, uploadMedia, useBadger } from '../../lib/store.ts';
import { asRows, asString, plural } from '../../lib/util.ts';
import { toast } from '../../ui/index.ts';

export const KIND: FieldDef = COLLECTION_BY_KEY.inspirations.fields.find((f) => f.key === 'kind')!;
const NOT_WORKS = ['image', 'link', 'note'];
/** The kinds a work can have. A kind the author typed counts as a work. */
export function useWorkKinds(): FieldOption[] {
  const kinds = useFieldOptions(KIND);
  return useMemo(() => kinds.filter((k) => !NOT_WORKS.includes(k.value)), [kinds]);
}

const ICONS: Record<string, string> = {
  film: 'Clapperboard', book: 'BookOpen', anime: 'Tv', game: 'Gamepad2', art: 'Palette', music: 'Music', image: 'Image', link: 'Link2', note: 'StickyNote',
};
export const kindIcon = (kind: string): string => (Object.hasOwn(ICONS, kind) ? ICONS[kind] : 'Lightbulb');
export const kindOption = (kind: string): FieldOption | undefined => KIND.options?.find((k) => k.value === kind);

/** Entries without a kind are listed as works, so they are never out of sight. */
export const isWork = (e: Entity): boolean => !NOT_WORKS.includes(asString(e.kind));

export const imagesOf = (e: Entity): ImageRef[] => asRows<ImageRef>(e.images).filter((x) => typeof x.src === 'string' && x.src !== '');

// ───────────────────────── web addresses ─────────────────────────

const URL_PATTERN = /^https?:\/\/\S+$/i;
export const isUrl = (text: string): boolean => URL_PATTERN.test(text.trim());
export const isImageUrl = (url: string): boolean => /\.(png|jpe?g|gif|webp|avif|svg|bmp)([?#]|$)/i.test(url);
export const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
export const safeHref = (url: string): string | undefined => (/^(https?|mailto):/i.test(url) ? url : /^[\w-]+(\.[\w-]+)+/.test(url) ? `https://${url}` : undefined);

const decode = (s: string): string => { try { return decodeURIComponent(s); } catch { return s; } };

/** "neon_street-02.jpg" -> "Neon street 02" */
export function tidyName(fileName: string): string {
  const base = decode(fileName).replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_\-+]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base || /^image$/i.test(base)) return 'Pasted image';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** A working title for a page: the words in its address, or else its site. */
export function nameFromUrl(url: string): string {
  try {
    const u = new URL(url);
    const last = u.pathname.split('/').filter(Boolean).pop() ?? '';
    const words = tidyName(last);
    return last && /[a-z]{2,}[ ][a-z0-9]/i.test(words) ? `${words} (${hostOf(url)})` : hostOf(url) + (last && !/^(watch|index)/i.test(last) ? `/${decode(last)}` : '');
  } catch { return url; }
}

/** Addresses in pasted text, when the text is nothing but addresses. */
export function urlsIn(text: string): string[] {
  const parts = text.trim().split(/\s+/).filter(Boolean);
  return parts.length && parts.every(isUrl) ? [...new Set(parts)] : [];
}

/** What a drag from another window carries: a picture's own address if there is one, else the link. */
export function urlFromDrop(data: DataTransfer): string {
  const html = data.getData('text/html');
  const img = html ? new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.getAttribute('src') ?? '' : '';
  if (isUrl(img) || img.startsWith('data:image/')) return img;
  const list = data.getData('text/uri-list').split('\n').map((x) => x.trim()).find((x) => x && !x.startsWith('#')) ?? '';
  return isUrl(list) ? list : '';
}

/** `picture`: the address is known to be an image even though it does not look like one. */
export async function addUrl(url: string, picture = false): Promise<Entity | null> {
  const image = picture || isImageUrl(url);
  const last = url.split(/[?#]/)[0].split('/').pop() ?? '';
  const e = await createEntity('inspirations', image
    ? { name: tidyName(last), kind: 'image', images: [{ src: url }] }
    : { name: nameFromUrl(url), kind: 'link', urls: [{ url }] }).catch(() => null);
  return e;
}

// ───────────────────────── image files ─────────────────────────

const extensionFor = (type: string): string => type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') || 'png';
const uploadName = (f: File): string => (f.name && f.name !== 'image.png' ? (/\.[a-z0-9]{2,5}$/i.test(f.name) ? f.name : `${f.name}.${extensionFor(f.type)}`) : `pasted-image.${extensionFor(f.type)}`);

export interface Job { key: number; file: File; name: string; preview: string; state: 'waiting' | 'busy' | 'done' | 'failed' }
export interface Imports { jobs: Job[]; take: (files: File[]) => void; retry: (job: Job) => void; dismiss: (job: Job) => void }

const AT_ONCE = 3;
let nextKey = 1;

/** One image entry per file. Lives in the view, so switching tabs does not lose track of a running import. */
export function useImports(): Imports {
  const [jobs, setJobs] = useState<Job[]>([]);
  const latest = useRef(jobs);
  latest.current = jobs;
  const mark = useCallback((key: number, state: Job['state']) => setJobs((all) => all.map((j) => (j.key === key ? { ...j, state } : j))), []);
  const drop = useCallback((keys: number[]) => setJobs((all) => all.filter((j) => {
    if (!keys.includes(j.key)) return true;
    URL.revokeObjectURL(j.preview);
    return false;
  })), []);
  useEffect(() => () => latest.current.forEach((j) => URL.revokeObjectURL(j.preview)), []);

  const run = useCallback(async (list: Job[]) => {
    const waiting = [...list];
    const made: Entity[] = [];
    const finished: number[] = [];
    const worker = async () => {
      for (let job = waiting.shift(); job; job = waiting.shift()) {
        mark(job.key, 'busy');
        try {
          const src = await uploadMedia(job.file, uploadName(job.file));
          made.push(await createEntity('inspirations', { name: job.name, kind: 'image', images: [{ src }] }));
          finished.push(job.key);
          mark(job.key, 'done');
        } catch { mark(job.key, 'failed'); /* the store has said why */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, list.length) }, worker));
    if (made.length) {
      const only = made.length === 1 ? made[0] : undefined;
      toast(only ? `Added "${asString(only.name)}"` : `Added ${plural(made.length, 'image')}`, { tone: 'ok', action: only && { label: 'Open full view', run: () => openEntity(only.id) } });
    }
    setTimeout(() => drop(finished), 1200);
  }, [mark, drop]);

  const take = useCallback((files: File[]) => {
    const images = files.filter((f) => f.type.startsWith('image/'));
    const other = files.filter((f) => !images.includes(f));
    if (other.length) toast(`Not an image: ${other.map((f) => f.name).join(', ')}`, { tone: 'error', key: 'insp-type' });
    if (!images.length) return;
    const fresh = images.map<Job>((file) => ({ key: nextKey++, file, name: tidyName(file.name), preview: URL.createObjectURL(file), state: 'waiting' }));
    setJobs((all) => [...all, ...fresh]);
    void run(fresh);
  }, [run]);
  const retry = useCallback((job: Job) => { void run([job]); }, [run]);
  const dismiss = useCallback((job: Job) => drop([job.key]), [drop]);
  return { jobs, take, retry, dismiss };
}

/** Put a picture on another entry as well. The file is shared, not copied. */
export async function attachImage(image: ImageRef, id: string): Promise<boolean> {
  const e = useBadger.getState().entities[id];
  if (!e) return false;
  const name = asString(e.name) || id;
  const open = { label: 'Open full view', run: () => openEntity(id) };
  if (imagesOf(e).some((x) => x.src === image.src)) { toast(`"${name}" already has this image`, { action: open }); return false; }
  const saved = await patchEntity(id, { images: [...asRows<ImageRef>(e.images), { src: image.src, ...(asString(image.caption) ? { caption: asString(image.caption) } : {}) }] }).catch(() => null);
  if (saved) toast(`Attached to "${name}"`, { tone: 'ok', action: open });
  return !!saved;
}

/** Open the system file chooser for images. */
export function chooseImages(onFiles: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.onchange = () => onFiles([...(input.files ?? [])]);
  input.click();
}
