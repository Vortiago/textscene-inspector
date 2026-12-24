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
import { rootOfEntries, type GlbObjectEntry } from './glbHierarchy';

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

// Read before the first override: a skinned mesh owns an updater that keeps it in skeleton space.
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

/** Puts the content of a joint at the identity, since the joint takes the transform of their glTF node. */
export function resetBoneContent(target: THREE.Object3D): void {
  writeNodeTransform(target, decomposeForR3F(undefined));
}

/**
 * @canonical Declare an imported node's resting pose before a clip binds, so the clip outlasts an edit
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

const NO_BOUNDS = { boundingSphere: null, boundingBox: null };

// three SkinnedMesh.js:138
/** Drops the bounds of each skinned mesh of a GLB, which three computes once, in the space of the world. */
export function forgetSkinnedBounds(entries: readonly GlbObjectEntry[]): void {
  // A walk from the root also reaches an overlay and a GLB below a node, which no entry holds.
  rootOfEntries(entries)?.traverse(dropSkinnedBounds);
}

function dropSkinnedBounds(object: THREE.Object3D): void {
  if ('isSkinnedMesh' in object) Object.assign(object, NO_BOUNDS);
}
