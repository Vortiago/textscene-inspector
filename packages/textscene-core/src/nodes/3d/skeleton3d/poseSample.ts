import type { Transform3D } from '../../../godot/math/transform3d.js';
import type { RelayLocal } from '../../shared/remotetransform/remoteTransforms.js';
import type { AnimatedPose, BonePoses } from './skeletonPose.js';

/** A transported bone-track sample, or the result of its connected attachments' ordered updates. */
export interface SampledSkeleton {
  drawn: BonePoses;
  locals: ReadonlyMap<string, Transform3D>;
}

export type BoneSample = AnimatedPose | SampledSkeleton;

/** The local node transform a relay pushes as a consequence of a bone track. */
export type BoneTransport = BoneSample | RelayLocal;
export const relayLocalKey = (path: string) => '\0relay:' + path;
