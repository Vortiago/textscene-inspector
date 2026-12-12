import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { applyPlacedParts, decomposeForR3F, type NodeTransformParts } from '../../nodeTransform';
import { godotBoneRest } from '../../../resources/formats/glb/godotNodes';
import { declaredPoses, publishDeclaredPose } from '../../animation/declaredPose';

// Keep the updater a node owns before its first override. A skinned mesh needs it to stay in skeleton space.
const intrinsicUpdate = perObject((target: THREE.Object3D) =>
  Object.hasOwn(target, 'updateMatrix') ? target.updateMatrix : undefined
);

function identity(target: THREE.Object3D) {
  writeLocal(target, decomposeForR3F(undefined));
}

/** Restore content after a scene override. Leave an unchanged animation target alone. */
export function resetBoneContent(target: THREE.Object3D): void {
  if (declaredPoses.get(target)?.file !== identity)
    publishDeclaredPose(target, identity, intrinsicUpdate(target));
}

export function writeNodeTransform(target: THREE.Object3D, transform: NodeTransformParts): void {
  if (godotBoneRest(target))
    publishDeclaredPose(target, (object) => writeLocal(object, transform), intrinsicUpdate(target));
  else writeLocal(target, transform);
}

function writeLocal(target: THREE.Object3D, transform: NodeTransformParts): void {
  const update = 'quaternion' in transform ? undefined : intrinsicUpdate(target);
  applyPlacedParts(target, transform);
  if (update) target.updateMatrix = update;
  target.updateMatrix();
}
