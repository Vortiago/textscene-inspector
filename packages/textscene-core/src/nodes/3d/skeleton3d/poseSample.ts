import { sameTransform3D, type Transform3D } from '../../../godot/math/transform3d.js';
import type { RelayLocal } from '../../shared/remotetransform/remoteTransforms.js';
import { sameEntries } from '../../../utils/sameEntries.js';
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

/**
 * Whether a held value moved the node. Plain tracks and a correction, which only draws, never do.
 *
 * @canonical Tell a held value that moved on from one that keeps its place
 * @perFrame
 */
export function isNewWrite(value: BoneTransport, last: BoneTransport | undefined): boolean {
  if ('bones' in value || ('correction' in value && value.correction)) return false;
  return hasMoved(value, last);
}

/** @perFrame */
function hasMoved(value: SampledSkeleton | RelayLocal, last: BoneTransport | undefined): boolean {
  if (!last) return true;
  if ('drawn' in value) return !('drawn' in last) || !sameSkeleton(value, last);
  return (
    !('correction' in last) ||
    last.correction !== value.correction ||
    !sameTransform3D(last.transform, value.transform)
  );
}

/** @perFrame */
function sameSkeleton(a: SampledSkeleton, b: SampledSkeleton): boolean {
  return a.drawn.samePose(b.drawn) && sameEntries(a.locals, b.locals, sameTransform3D);
}
