// The kinds of exchange, and the schema's own definitions of an exchange's fields.

import type { FieldDef } from '../../../shared/schema.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { CollectionKey, Hue } from '../../../shared/types.ts';
import { asString } from '../../lib/util.ts';

const SUB: Record<string, FieldDef> = Object.fromEntries(
  (COLLECTION_BY_KEY.dialogues.fields.find((f) => f.key === 'nodes')?.fields ?? []).map((f) => [f.key, f]),
);

const targets = (key: string): CollectionKey[] => { const { to } = SUB[key] ?? {}; return Array.isArray(to) ? to : []; };
export const NEEDS_TO = targets('requires');
export const GIVES_TO = targets('gives');
/** Who or what a conversation can be with: a character, or a computer or other interactable. */
const withField = COLLECTION_BY_KEY.dialogues.fields.find((f) => f.key === 'character')?.to;
export const WITH: CollectionKey[] = Array.isArray(withField) ? withField : ['characters'];

/** What a field of an exchange is called. */
export const partLabel = (key: string): string => SUB[key]?.label ?? key;

export interface Kind { value: string; label: string; hue: Hue; icon: string; prompt: string }

const LOOKS: Record<string, { icon: string; prompt: string }> = {
  ask: { icon: 'CircleHelp', prompt: 'What the player asks' },
  show: { icon: 'Package', prompt: 'What the player shows' },
  recall: { icon: 'Lightbulb', prompt: 'What the player brings up' },
  npc: { icon: 'MessageSquare', prompt: 'What the player does' },
  examine: { icon: 'ScanSearch', prompt: 'What the player looks at closely' },
  open: { icon: 'FolderOpen', prompt: 'What the player opens or reads' },
  use: { icon: 'ToggleRight', prompt: 'What the player switches or sets' },
};

export const KINDS: Kind[] = (SUB.kind?.options ?? []).map((o) => ({
  value: o.value, label: o.label, hue: o.hue ?? 'slate', ...(LOOKS[o.value] ?? { icon: 'MessageCircle', prompt: 'What the player does' }),
}));

export function kindOf(value: unknown): Kind {
  const v = asString(value) || 'ask';
  return KINDS.find((k) => k.value === v) ?? { value: v, label: v, hue: 'slate', icon: 'MessageCircle', prompt: 'What the player does' };
}

/** What gives are called, in the order they are listed. */
export const REWARDS: { type: CollectionKey; label: string; verb: string }[] = [
  { type: 'items', label: 'Items', verb: 'Received' },
  { type: 'clues', label: 'Facts', verb: 'Learned' },
  { type: 'secrets', label: 'Secrets', verb: 'Learned' },
  { type: 'locations', label: 'Places', verb: 'Can now go to' },
];
