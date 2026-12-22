/** Where an instance sits, as the scene cull measures it, and the two ways a drawer places one. */

import * as THREE from 'three';
import type { RefObject } from 'react';
import type { Aabb } from '../../godot/math/aabb';
import { CMP_EPSILON } from '../../godot/math/math';
import type { Transform3D } from '../../godot/math/transform3d';
import { transform3DToMatrix } from '../nodeTreeTransforms';
import { visibleInTree } from '../visibleInTree';

export interface InstancePlacement {
  /** Writes the node's world transform as Godot holds it. False before the node mounts. */
  nodeMatrixWorld(target: THREE.Matrix4): boolean;
  /** Writes the instance's own AABB in node space. False before its geometry exists. */
  ownAabb(target: THREE.Box3): boolean;
  /**
   * Whether the node is visible in the tree. Godot unpairs a hidden instance from the scene cull
   * (`renderer_scene_cull.cpp:1051-1052`), so it is no visibility parent.
   */
  isVisibleInTree(): boolean;
}

/** Where an instance sits until its drawer places it: nowhere, so the cull cannot measure it. */
export const UNPLACED: InstancePlacement = Object.freeze({
  nodeMatrixWorld: () => false,
  ownAabb: () => false,
  isVisibleInTree: () => false,
});

/**
 * Writes a Godot AABB into a three box.
 * @perFrame
 */
export function copyAabb(target: THREE.Box3, { position, size }: Aabb): void {
  target.min.set(position.x, position.y, position.z);
  target.max.set(position.x + size.x, position.y + size.y, position.z + size.z);
}

/**
 * An instance whose mesh draws in the node's own space, under the node object's live pose: a
 * MeshInstance3D, or a CSG root, whose mesh is a child of its node group. A mesh with no vertices
 * yet, which is still loading or evaluating, has no box.
 */
export function livePlacement(
  nodeRef: RefObject<THREE.Object3D | null>,
  meshRef: RefObject<{ geometry: THREE.BufferGeometry } | null>
): InstancePlacement {
  return {
    nodeMatrixWorld: livePose(nodeRef),
    isVisibleInTree: liveVisibility(nodeRef),
    ownAabb(target) {
      return meshRef.current !== null && writeSurfaceBox(meshRef.current.geometry, target);
    },
  };
}

/**
 * As `livePlacement`, for a mesh of several drawn parts, which share the node's space: one box
 * over all of them, as the rendering server holds one box for the whole mesh.
 */
export function partsPlacement(
  nodeRef: RefObject<THREE.Object3D | null>,
  geometries: readonly THREE.BufferGeometry[]
): InstancePlacement {
  return {
    nodeMatrixWorld: livePose(nodeRef),
    isVisibleInTree: liveVisibility(nodeRef),
    ownAabb: (target) => unionOfBoxes(geometries, target),
  };
}

/** @perFrame */
function unionOfBoxes(geometries: readonly THREE.BufferGeometry[], target: THREE.Box3): boolean {
  target.makeEmpty();
  for (let i = 0; i < geometries.length; i++) {
    if (writeSurfaceBox(geometries[i]!, surfaceBox)) target.union(surfaceBox);
  }
  return !target.isEmpty();
}

/** Scratch for one part of `unionOfBoxes`. */
const surfaceBox = new THREE.Box3();

/**
 * Writes the box of the mesh surface `geometry` holds. False while it holds no vertices.
 * @perFrame rendering_server.cpp:456-458
 */
function writeSurfaceBox(geometry: THREE.BufferGeometry, target: THREE.Box3): boolean {
  if (!geometry.getAttribute('position')) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = target.copy(geometry.boundingBox!);
  if (target.isEmpty()) return false;
  max.set(
    Math.max(max.x, min.x + CMP_EPSILON),
    Math.max(max.y, min.y + CMP_EPSILON),
    Math.max(max.z, min.z + CMP_EPSILON)
  );
  return true;
}

/** An instance whose box its data gives, or none, under the node object's live pose. */
export function boxPlacement(
  nodeRef: RefObject<THREE.Object3D | null>,
  ownAabb: Aabb | null
): InstancePlacement {
  return {
    nodeMatrixWorld: livePose(nodeRef),
    isVisibleInTree: liveVisibility(nodeRef),
    ownAabb(target) {
      if (ownAabb) copyAabb(target, ownAabb);
      return ownAabb !== null;
    },
  };
}

/** A box its drawer measures once, such as a GridMap octant's, under the node object's live pose. */
export function measuredPlacement(
  nodeRef: RefObject<THREE.Object3D | null>,
  box: THREE.Box3
): InstancePlacement {
  return {
    nodeMatrixWorld: livePose(nodeRef),
    isVisibleInTree: liveVisibility(nodeRef),
    ownAabb(target) {
      target.copy(box);
      return !box.isEmpty();
    },
  };
}

function livePose(nodeRef: RefObject<THREE.Object3D | null>): InstancePlacement['nodeMatrixWorld'] {
  return (target) => copyNodePose(nodeRef, target);
}

/** @perFrame */
function copyNodePose(nodeRef: RefObject<THREE.Object3D | null>, target: THREE.Matrix4): boolean {
  const node = nodeRef.current;
  if (node) target.copy(node.matrixWorld);
  return node !== null;
}

function liveVisibility(objectRef: RefObject<THREE.Object3D | null>): InstancePlacement['isVisibleInTree'] {
  return () => isObjectVisible(objectRef);
}

/** @perFrame */
function isObjectVisible(objectRef: RefObject<THREE.Object3D | null>): boolean {
  return objectRef.current !== null && visibleInTree(objectRef.current);
}

/**
 * An instance whose live pose a billboard or `fixed_size` rewrites every frame, which Godot's
 * instance transform never sees: its authored `transform` under its three parent, and `ownAabb`.
 */
export function authoredPlacement(
  objectRef: RefObject<THREE.Object3D | null>,
  transform: Transform3D | undefined,
  ownAabb: Aabb
): InstancePlacement {
  const local = transform ? transform3DToMatrix(transform) : new THREE.Matrix4();
  return {
    nodeMatrixWorld(target) {
      const parent = objectRef.current?.parent;
      if (!parent) return false;
      target.multiplyMatrices(parent.matrixWorld, local);
      return true;
    },
    ownAabb(target) {
      copyAabb(target, ownAabb);
      return true;
    },
    isVisibleInTree: liveVisibility(objectRef),
  };
}
