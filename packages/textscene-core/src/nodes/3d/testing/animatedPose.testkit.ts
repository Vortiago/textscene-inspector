import { ModifierPlayback, type AnimatedPose, type BonePose } from '../skeleton3d/skeletonPose';
import type { Quaternion } from '../../../godot/math/quaternion';
import type { Vector3 } from '../../../godot/math/vector';

/** @canonical Build a bone track sample for a pose test */
export function animatedPose(
  name: string,
  parts: { position?: Vector3; rotation?: Quaternion; scale?: Vector3 },
  step: AnimatedPose['step'] = { delta: 0, restarts: true },
  playback = new ModifierPlayback()
): AnimatedPose {
  const pose: BonePose = {
    ...(parts.position && { position: [parts.position] }),
    ...(parts.rotation && { rotation: [parts.rotation] }),
    ...(parts.scale && { scale: [parts.scale] }),
  };
  return { bones: new Map([[name, pose]]), step, playback };
}
