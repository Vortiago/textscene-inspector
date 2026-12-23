/**
 * Puts a skinned mesh in the space Godot gives it: below the Skeleton3D, with its own transform
 * relative to the skeleton (Godot resets the mesh node's glTF transform there, `gltf_document.cpp:5919`).
 * Three's attached bind mode cancels the mesh's transform, so the mesh draws detached, with its
 * world matrix `S * O * S^-1` for the skeleton frame `S`.
 */

import * as THREE from 'three';
import { frameGroupPath, godotJoint } from './godotNodes';
import { skinnedSurfaces } from './meshInstances';

interface Placement {
  /** The skeleton frame, which the bones pose the vertices in. */
  readonly frame: THREE.Object3D;
  /** What holds the mesh's own transform: the frame, or world space for a top_level mesh. */
  space: THREE.Object3D;
  /** The own transform of the mesh, as its last matrix update composed it. */
  readonly own: THREE.Matrix4;
}

// eslint-disable-next-line no-restricted-syntax -- a placement records the frame before any pose changes a parent
const placements = new WeakMap<THREE.Object3D, Placement>();

export function placedMeshFrame(object: THREE.Object3D): THREE.Object3D | undefined {
  return placements.get(object)?.frame;
}

/** Puts the own transform of a placed mesh in `space`, or back in its skeleton frame for null. */
export function setPlacedMeshSpace(mesh: THREE.Object3D, space: THREE.Object3D | null): void {
  const placement = placements.get(mesh);
  if (placement) placement.space = space ?? placement.frame;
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

type UpdateMatrix = THREE.Object3D['updateMatrix'];

/** The `updateMatrix` of a placed mesh whose own transform `compose` writes to its matrix. */
export function updateInSkeletonSpace(compose: UpdateMatrix): UpdateMatrix {
  return function (this: THREE.Object3D): void {
    compose.call(this);
    const placement = placements.get(this);
    if (!placement) return;
    const { frame, space, own } = placement;
    own.copy(this.matrix);
    if (!this.parent) return;
    // The frame may sit later in tree order, so its matrix would still be last update's.
    frame.updateWorldMatrix(true, false);
    frameInverse.copy(frame.matrixWorld).invert();
    if (this.parent === space) {
      this.matrix.multiply(frameInverse);
      return;
    }
    parentInverse.copy(this.parent.matrixWorld).invert();
    // local = parent^-1 * W * O * S^-1, so world = W * O * S^-1: W is the `space`, S the `frame`.
    this.matrix.premultiply(space.matrixWorld).multiply(frameInverse).premultiply(parentInverse);
  };
}

/** The `updateMatrix` of a child of the placed `mesh`, which stands at the mesh's node at its own scale. */
export function updateAtPlacedNode(mesh: THREE.Object3D): UpdateMatrix | undefined {
  const frame = placedMeshFrame(mesh);
  if (!frame) return undefined;
  return function (this: THREE.Object3D): void {
    this.matrix.copy(frame.matrixWorld).scale(this.scale);
    this.matrixWorldNeedsUpdate = true;
  };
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
  const placement = placements.get(object) ?? placementOfHolder(object);
  if (!placement) return target.copy(object.matrixWorld);
  return target.multiplyMatrices(placement.space.matrixWorld, placement.own);
}

/** The placement of the mesh node that holds `object`, one of its several surfaces. */
function placementOfHolder(object: THREE.Object3D): Placement | undefined {
  return 'isSkinnedMesh' in object && object.parent ? placements.get(object.parent) : undefined;
}

/** Call once on the object of a skinned mesh whose Godot node sits below its Skeleton3D. */
export function placeSkinnedMeshInSkeletonSpace(mesh: THREE.Object3D): void {
  const surfaces = skinnedSurfaces(mesh);
  for (const surface of surfaces) {
    // Godot reads the vertices in skeleton space, whatever transform the glTF gives the mesh.
    surface.bind(surface.skeleton, new THREE.Matrix4());
    surface.bindMode = THREE.DetachedBindMode;
  }
  const frame = surfaces[0] ? skeletonFrame(surfaces[0]) : null;
  if (frame) placements.set(mesh, { frame, space: frame, own: new THREE.Matrix4() });
  mesh.position.set(0, 0, 0);
  mesh.quaternion.identity();
  mesh.scale.set(1, 1, 1);
  mesh.updateMatrix = updateInSkeletonSpace(THREE.Object3D.prototype.updateMatrix);
}
