/**
 * The one way a driver moves the scene through its mixer: it runs the move, then announces the pose
 * to the y-sort and every other pose listener, so no driver branch can skip the announcement.
 */

import { useCallback } from 'react';
import type { AnimationAction } from 'three';
import { useAnnounceMixerPose } from '../contexts/AnimatedValueContext';
import { mixerOutputs } from './mixerOutputs';

/** Answers `writePose(actions, move)`: `move` updates, seeks or restores what `actions` drive. */
export function useWriteMixerPose(): (
  actions: ReadonlyMap<string, AnimationAction>,
  move: () => void,
  delta?: number
) => void {
  const announceMixerPose = useAnnounceMixerPose();
  return useCallback(
    (actions, move, delta) => {
      const outputs = mixerOutputs(actions);
      if (outputs.declared) outputs.declared(move, delta);
      else move();
      outputs.blendShapes?.();
      announceMixerPose(outputs.uuids);
    },
    [announceMixerPose]
  );
}
