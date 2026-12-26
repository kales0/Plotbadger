// The choices of a select field and the dropdown for them. An open field also offers what other entries of
// the project use, and takes new text.

import type { FieldDef, FieldOption } from '../../shared/schema.ts';
import { matchOption, optionsIn } from '../../shared/options.ts';
import { useBadger } from '../lib/store.ts';
import { asString } from '../lib/util.ts';
import { OptionSelect } from '../ui/Inputs.tsx';

/**
 * Every choice of a field: its options, then the custom values in use in this project, whatever the branch.
 * `def` must be the definition from the schema itself, which also covers the sub-fields of rows.
 * The same array until the choices change.
 */
export const useFieldOptions = (def: FieldDef): FieldOption[] => useBadger((s) => optionsIn(def, s.index));

/** "New kind…": the text box that adds a choice. */
export const newOptionLabel = (def: FieldDef): string => `New ${def.label.toLowerCase()}…`;

export interface FieldSelectProps {
  def: FieldDef;
  value: unknown;
  /** undefined = cleared. */
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  clearable?: boolean;
}

/** OptionSelect for a schema field. */
export function FieldSelect({ def, value, onChange, placeholder, clearable }: FieldSelectProps) {
  const options = useFieldOptions(def);
  return (
    <OptionSelect
      value={asString(value) || undefined} options={options} onChange={onChange} label={def.label} placeholder={placeholder} clearable={clearable}
      onCreate={def.open ? (text) => onChange(matchOption(options, text)) : undefined} createLabel={newOptionLabel(def)}
    />
  );
}
