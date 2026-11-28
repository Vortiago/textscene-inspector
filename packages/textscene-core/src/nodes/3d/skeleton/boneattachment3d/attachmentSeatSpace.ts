import { multiplyTransform3D, type Transform3D } from '../../../../godot/math/transform3d.js';
import { parentPathOf } from '../../../../utils/nodePath.js';

/** @canonical The transform parent of a BoneAttachment3D seat */
export function seatParent(path: string, topLevel: boolean | undefined): string | null {
  return topLevel ? null : parentPathOf(path);
}

/** @canonical The local and global transforms of an external BoneAttachment3D seat */
export function externalBoneSeat(
  bone: Transform3D,
  skeleton: Transform3D,
  parentInverse: Transform3D | null
) {
  const global = multiplyTransform3D(skeleton, bone);
  return { global, local: parentInverse ? multiplyTransform3D(parentInverse, global) : global };
}
