// The picture that stands for an entry wherever it is named: its first image.

import type { Entity, ImageRef } from '../../shared/types.ts';
import { mediaUrl } from '../lib/store.ts';
import { asRows, asString } from '../lib/util.ts';

/** The address of an entry's first image, or '' when it has none. */
export function coverOf(e: Entity | undefined): string {
  const src = e ? asString(asRows<ImageRef>(e.images).find((x) => asString(x.src))?.src) : '';
  return src ? mediaUrl(src) : '';
}
