import type { AnimationAction } from 'three';

/** @canonical Whether an animation action owns the properties its mixer drew. A paused action still can */
export function contributesToPose(action: AnimationAction): boolean {
  return action.isScheduled() && action.enabled && action.getEffectiveWeight() > 0;
}
