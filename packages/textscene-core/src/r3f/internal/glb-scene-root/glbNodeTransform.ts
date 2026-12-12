import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  applyPlacedParts,
  decomposeForR3F,
  placedLocalParts,
  type NodeTransformParts,
} from '../../nodeTransform';
import { godotBoneRest } from '../../../resources/formats/glb/godotNodes';
import { declaredPoses, publishDeclaredPose, type DeclaredPose } from '../../animation/declaredPose';

// Keep the updater a node owns before its first override. A skinned mesh needs it to stay in skeleton space.
const intrinsicUpdate = perObject((target: THREE.Object3D) =>
  Object.hasOwn(target, 'updateMatrix') ? target.updateMatrix : undefined
);

/** A relay supplies its own local, including when the mixer reads it on a scratch object. */
export function glbPose(file: (target: THREE.Object3D) => void): DeclaredPose {
  return (target, local, basisKeyed) => {
    if (!local) return file(target);
    const parts = placedLocalParts(local);
    if (basisKeyed) delete parts.updateMatrix;
    writeLocal(target, parts);
  };
}

const identity = glbPose((target) => writeLocal(target, decomposeForR3F(undefined)));

/** Restore content after a scene override. Leave an unchanged animation target alone. */
export function resetBoneContent(target: THREE.Object3D): void {
  if (declaredPoses.get(target)?.file !== identity)
    publishDeclaredPose(target, identity, intrinsicUpdate(target));
}

export function writeNodeTransform(target: THREE.Object3D, transform: NodeTransformParts): void {
  if (godotBoneRest(target))
    publishDeclaredPose(
      target,
      glbPose((object) => writeLocal(object, transform)),
      intrinsicUpdate(target)
    );
  else writeLocal(target, transform);
}

function writeLocal(target: THREE.Object3D, transform: NodeTransformParts): void {
  const update = 'quaternion' in transform ? undefined : intrinsicUpdate(target);
  applyPlacedParts(target, transform);
  if (update) target.updateMatrix = update;
  target.updateMatrix();
}
