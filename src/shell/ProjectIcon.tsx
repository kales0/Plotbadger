// The square that stands for a project: its icon if it has one, otherwise the first letter of its name.

import { mediaUrl } from '../lib/store.ts';
import { asString, cx } from '../lib/util.ts';

export function ProjectIcon({ slug, icon, name, size }: { slug: string; icon: unknown; name: string; size?: 'sm' | 'lg' }) {
  const src = asString(icon);
  const cls = cx('nav-monogram', size && `is-${size}`);
  if (src) return <img className={cx(cls, 'is-image')} src={mediaUrl(src, slug)} alt="" />;
  return <span className={cls} aria-hidden>{(name.match(/[\p{L}\p{N}]/u)?.[0] ?? 'S').toUpperCase()}</span>;
}
