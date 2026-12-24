import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import {
  applyPlacedParts,
  decomposeForR3F,
  placedLocalParts,
  type NodeTransformParts,
} from '../../nodeTransform';
import type { Transform3D } from '../../../godot/math/transform3d';
import { vector3Scaled } from '../../../godot/math/vector';
import { godotBoneRest } from '../../../resources/formats/glb/godotNodes';
import { authorPose } from '../../animation/clipPlayback/movedTargets';
import { declaredPoses, publishDeclaredPose, type DeclaredPose } from '../../animation/declaredPose';

/** The first object's basis carries the bake, so descendant offsets use unscaled units. */
export function bakedLocal(local: Transform3D, top: boolean, bake: number): Transform3D {
  if (bake === 1) return local;
  if (!top) return { ...local, origin: vector3Scaled(local.origin, 1 / bake) };
  return {
    basis_x: vector3Scaled(local.basis_x, bake),
    basis_y: vector3Scaled(local.basis_y, bake),
    basis_z: vector3Scaled(local.basis_z, bake),
    origin: local.origin,
  };
}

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
    writeDeclaredLocal(target, parts);
  };
}

const identity = glbPose((target) => writeDeclaredLocal(target, decomposeForR3F(undefined)));

/** Restore content after a scene override. Leave an unchanged animation target alone. */
export function resetBoneContent(target: THREE.Object3D): void {
  if (declaredPoses.get(target)?.file !== identity)
    publishDeclaredPose(target, identity, intrinsicUpdate(target));
}

/** The transform of the file, or of the last override. A clip can hold the object at another one. */
export const ownTransformOf = perObject(({ position, quaternion, scale }: THREE.Object3D) => ({
  position: position.clone(),
  quaternion: quaternion.clone(),
  scale: scale.clone(),
}));

/** Places `target` by its own transform. A clip that holds the node keeps it, unless the transform is new. */
export function placeGlbNode(target: THREE.Object3D, place: () => void): void {
  authorPose(target, place);
  target.updateMatrix();
}

export function writeNodeTransform(target: THREE.Object3D, transform: NodeTransformParts): void {
  if (godotBoneRest(target))
    publishDeclaredPose(
      target,
      glbPose((object) => writeDeclaredLocal(object, transform)),
      intrinsicUpdate(target)
    );
  else
    placeGlbNode(target, () => {
      writeLocal(target, transform, 'quaternion' in transform ? undefined : intrinsicUpdate(target));
      const own = ownTransformOf(target);
      own.position.copy(target.position);
      own.quaternion.copy(target.quaternion);
      own.scale.copy(target.scale);
    });
}

// A relay reuses its scratch object. Only a mounted target has an updater to restore.
function writeDeclaredLocal(target: THREE.Object3D, transform: NodeTransformParts): void {
  writeLocal(target, transform, declaredPoses.get(target)?.intrinsicUpdate);
}

function writeLocal(
  target: THREE.Object3D,
  transform: NodeTransformParts,
  update?: THREE.Object3D['updateMatrix']
): void {
  applyPlacedParts(target, transform);
  if (update && update !== THREE.Object3D.prototype.updateMatrix) target.updateMatrix = update;
  target.updateMatrix();
}
