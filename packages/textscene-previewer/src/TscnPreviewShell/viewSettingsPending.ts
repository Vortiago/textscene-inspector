import { useState } from 'react';
import { useViewportMode } from '../ViewportMode/ViewportModeContext.js';
import type { ViewSettle } from './viewSettle.js';

/** What the last render saw, and whether the view has a change it has not drawn. */
interface Seen {
  readonly settle: ViewSettle;
  readonly settings: string;
  readonly mode: string;
  readonly hasUndrawnChange: boolean;
}

/** Whether the view still draws a Display or quality change made since it last settled. */
export function useViewSettingsPending(settle: ViewSettle): boolean {
  const { mode, show, quality } = useViewportMode();
  // By value, as a mode switch makes a new `show`, and without Performance, a panel over the view.
  const settings = JSON.stringify([{ ...show, performance: false }, quality]);
  const [seen, setSeen] = useState<Seen>({ settle, settings, mode, hasUndrawnChange: false });
  if (settle !== seen.settle || settings !== seen.settings || mode !== seen.mode)
    setSeen({ settle, settings, mode, hasUndrawnChange: hasUndrawnChange(seen, settle, settings, mode) });
  return settle.status === 'pending' && seen.hasUndrawnChange;
}

/** A settle seen now drew the settings of the last render: the view hears this render's in its effects. */
function hasUndrawnChange(seen: Seen, settle: ViewSettle, settings: string, mode: string): boolean {
  // A mode switch redraws the whole view, and decides the fog of an unchosen quality: no Display change.
  if (mode !== seen.mode) return false;
  const hasEnded = settle !== seen.settle && settle.status !== 'pending';
  return (seen.hasUndrawnChange && !hasEnded) || settings !== seen.settings;
}
