import { useState } from 'react';
import { useViewportMode } from '../ViewportMode/ViewportModeContext.js';
import type { ViewSettle } from './viewSettle.js';

/** Whether the view still draws a Display or quality change made since it last settled. */
export function useViewSettingsPending(settle: ViewSettle): boolean {
  const { show, quality } = useViewportMode();
  // By value: a mode switch hands the view a new `show` object of the same keys.
  const settings = JSON.stringify([show, quality]);
  // Each settle is a new answer, so the settings it drew are those in force as it arrives.
  const [drawn, setDrawn] = useState({ settle, settings });
  if (settle !== drawn.settle && settle.status === 'settled') setDrawn({ settle, settings });
  return settle.status === 'pending' && drawn.settings !== settings;
}
