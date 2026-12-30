import { useMemo } from 'react';
import type { AnimationDriverEntry } from '../../contexts/AnimationDriverContext.js';
import type { ClipRig } from './clipBinding.js';

/** @canonical The clips of a driver as one AnimationMixer plays them, less its root motion track */
export function useClipRig(driver: AnimationDriverEntry | null, rootMotionTrack: string): ClipRig | null {
  return useMemo(
    () => driver && { object: driver.object, bind: () => driver.bind(rootMotionTrack) },
    [driver, rootMotionTrack]
  );
}
