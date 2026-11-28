import type { Transform3D } from '../../../godot/math/transform3d.js';
import type { AnimatedPose, BonePoses } from './skeletonPose.js';

/** A transported bone-track sample, or the result of its connected attachments' ordered updates. */
export interface SampledSkeleton {
  drawn: BonePoses;
  local(path: string): Transform3D | undefined;
}

export type BoneSample = AnimatedPose | SampledSkeleton;
