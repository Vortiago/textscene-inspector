/**
 * Puts a skinned mesh in the space Godot gives it: below the Skeleton3D, with its own transform
 * relative to the skeleton (Godot resets the mesh node's glTF transform there, `gltf_document.cpp:5919`).
 * Three's attached bind mode cancels the mesh's transform, so the mesh draws detached, with its
 * world matrix `S * O * S^-1` for the skeleton frame `S`.
 */

import * as THREE from 'three';
import { frameGroupPath, godotJoint } from './godotNodes';

// eslint-disable-next-line no-restricted-syntax -- a placement records the frame before any pose changes a parent
const frameOfPlacedMesh = new WeakMap<THREE.Object3D, THREE.Object3D>();

export function placedMeshFrame(object: THREE.Object3D): THREE.Object3D | undefined {
  return frameOfPlacedMesh.get(object);
}

const frameInverse = new THREE.Matrix4();
const parentInverse = new THREE.Matrix4();

/* A joint may have more bones above it than those the skin names (skin_tool.cpp:642-646). */
export function skeletonFrame(mesh: THREE.SkinnedMesh): THREE.Object3D | null {
  const bone = nearestBone(mesh.skeleton.bones);
  if (!bone) return null;
  const path = godotJoint(bone)?.skeleton;
  if (path !== undefined) {
    for (let parent = bone.parent; parent; parent = parent.parent) {
      if (frameGroupPath(parent) === path) return parent;
    }
  }
  return bone.parent;
}

function depthOf(object: THREE.Object3D): number {
  return object.parent ? depthOf(object.parent) + 1 : 0;
}

/** The first of the bones that is nearest the root, or undefined for none. */
function nearestBone(bones: readonly THREE.Bone[]): THREE.Bone | undefined {
  let nearest: THREE.Bone | undefined;
  for (let i = 0; i < bones.length; i++) {
    if (!nearest || depthOf(bones[i]!) < depthOf(nearest)) nearest = bones[i];
  }
  return nearest;
}

function updateMatrixInSkeletonSpace(this: THREE.SkinnedMesh): void {
  THREE.Object3D.prototype.updateMatrix.call(this);
  const frame = placedMeshFrame(this);
  if (!frame || !this.parent) return;
  // The frame may sit later in tree order, so its matrix would still be last update's.
  frame.updateWorldMatrix(true, false);
  frameInverse.copy(frame.matrixWorld).invert();
  if (this.parent === frame) {
    this.matrix.multiply(frameInverse);
    return;
  }
  parentInverse.copy(this.parent.matrixWorld).invert();
  // local = parent^-1 * S * O * S^-1, so that world = parent * local = S * O * S^-1.
  this.matrix.premultiply(frame.matrixWorld).multiply(frameInverse).premultiply(parentInverse);
}

/**
 * The matrix Godot gives the node `object` stands for, in `target`. A skinned mesh below a
 * Skeleton3D is the frame times its own transform, where three's world matrix is `S * O * S^-1`.
 * Bounds, and the pose a visibility range measures, ask for this one.
 *
 * @canonical The Godot world matrix of a node in an instanced GLB, which is not three's for a skinned mesh
 * @perFrame
 */
export function godotMatrixWorld(object: THREE.Object3D, target: THREE.Matrix4): THREE.Matrix4 {
  const frame = placedMeshFrame(object);
  if (!frame) return target.copy(object.matrixWorld);
  return target.compose(object.position, object.quaternion, object.scale).premultiply(frame.matrixWorld);
}

/** Call once on a skinned mesh whose Godot node sits below its Skeleton3D. */
export function placeSkinnedMeshInSkeletonSpace(mesh: THREE.SkinnedMesh): void {
  // The identity bind matrix gives the vertices the space Godot reads them in, whatever the glTF
  // transform of the mesh node and its parents were at load.
  mesh.bind(mesh.skeleton, new THREE.Matrix4());
  mesh.bindMode = THREE.DetachedBindMode;
  const frame = skeletonFrame(mesh);
  if (frame) frameOfPlacedMesh.set(mesh, frame);
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.set(1, 1, 1);
  mesh.updateMatrix = updateMatrixInSkeletonSpace;
}
