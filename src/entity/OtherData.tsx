// What an entry's file holds that the schema does not know. It is kept as it is, and can be read.

import type { Entity } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { isEmpty } from '../lib/util.ts';

/** Fields the app manages itself; not in the schema but not "unknown" either. */
const INTERNAL_KEYS = new Set(['pos']);

export function otherData(e: Entity): [string, unknown][] {
  const known = new Set<string>([...BASE_KEYS, ...(COLLECTION_BY_KEY[e.type]?.fields ?? []).map((f) => f.key)]);
  return Object.entries(e).filter(([k, v]) => !known.has(k) && !INTERNAL_KEYS.has(k) && !isEmpty(v));
}

export function OtherData({ data }: { data: [string, unknown][] }) {
  return <dl className="ed-extra">{data.map(([k, v]) => <div key={k}><dt className="label">{k}</dt><dd className="mono">{typeof v === 'string' ? v : JSON.stringify(v, null, 2)}</dd></div>)}</dl>;
}
