import type { Hue } from '../../../shared/types.ts';
import { Badge, Button, Chip, Menu } from '../../ui/index.ts';

export interface FilterOption { value: string; label: string; hue?: Hue; icon?: string; count?: number }

/** Button that opens a list of ticks. Hidden while there is nothing to choose between. */
export function FilterMenu({ label, options, value, onChange }: { label: string; options: FilterOption[]; value: string[]; onChange: (value: string[]) => void }) {
  if (options.length < 2 && !value.length) return null;
  // A remembered choice may no longer be on offer; it must still be possible to untick it.
  const all = [...options, ...value.filter((v) => !options.some((o) => o.value === v)).map((v): FilterOption => ({ value: v, label: v }))];
  return (
    <Menu
      label={`Filter by ${label.toLowerCase()}`}
      items={[
        ...all.map((o) => ({
          label: <Chip hue={o.hue ?? 'slate'} icon={o.icon}>{o.label}</Chip>, hint: o.count, checked: value.includes(o.value), keepOpen: true,
          onSelect: () => onChange(value.includes(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value]),
        })),
        ...(value.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => onChange([]) }] : []),
      ]}
      trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>{label}{value.length > 0 && <> <Badge solid>{value.length}</Badge></>}</Button>}
    />
  );
}

/** Options from a list of values, most frequent first. */
export function countOptions(values: string[], describe: (value: string) => Omit<FilterOption, 'value' | 'count'>): FilterOption[] {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, count, ...describe(value) }));
}
