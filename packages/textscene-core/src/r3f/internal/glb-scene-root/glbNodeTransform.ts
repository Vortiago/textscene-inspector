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
import { localParts } from '../../../resources/formats/glb/godotNodes';
import { updateInSkeletonSpace } from '../../../resources/formats/glb/skinnedMeshSpace';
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

// Keep the updater a node owns before its first override: a skinned mesh's, which keeps it in skeleton space.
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

/** The pose `parts` gives an object while no relay supplies a local. */
export const posedAt = (parts: NodeTransformParts): DeclaredPose =>
  glbPose((target) => writeDeclaredLocal(target, parts));

/** Puts what a joint carries at the identity, since the joint takes the glTF transform of both. */
export function resetBoneContent(target: THREE.Object3D): void {
  writeNodeTransform(target, decomposeForR3F(undefined));
}

/**
 * @canonical Let a clip keep a GLB node that an edit gives another pose, called before the clip binds
 */
export function declareRestingPose(target: THREE.Object3D): void {
  if (!declaredPoses.has(target)) writeNodeTransform(target, localParts(target));
}

/** A mixer that stops and a relay that lets go give `target` back to `parts`. */
export function writeNodeTransform(target: THREE.Object3D, parts: NodeTransformParts): void {
  publishDeclaredPose(target, posedAt(parts), intrinsicUpdate(target));
}

// A relay reuses its scratch object. Only a mounted target has an updater to restore.
function writeDeclaredLocal(target: THREE.Object3D, transform: NodeTransformParts): void {
  const update = declaredPoses.get(target)?.intrinsicUpdate;
  applyPlacedParts(target, transform);
  if (update && update !== THREE.Object3D.prototype.updateMatrix)
    target.updateMatrix = transform.updateMatrix ? updateInSkeletonSpace(transform.updateMatrix) : update;
  target.updateMatrix();
}
