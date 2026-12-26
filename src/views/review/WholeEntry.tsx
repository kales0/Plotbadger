// Under a change: the entry as it is now, closed until asked for.

import { useState } from 'react';
import { EntitySheet, Slide } from '../../entity/index.ts';
import { Button } from '../../ui/index.ts';

/** The change is written out above it. */
const OMIT = ['review'];

export function WholeEntry({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button size="sm" variant="ghost" icon={open ? 'ChevronDown' : 'ChevronRight'} aria-expanded={open} onClick={() => setOpen(!open)}>Whole entry</Button>
      <Slide open={open}><EntitySheet id={id} omit={OMIT} dense /></Slide>
    </div>
  );
}
