/**
 * A glTF-shaped THREE graph from `parent/child` paths, shared by the GLB-override suites so they
 * test one shape. Nodes are `Mesh`, the type override paths target, and carry the tags of a loaded glTF.
 */

import * as THREE from 'three';
import { expect } from 'vitest';
import type { TscnNode } from '../../../parser/types';
import { flattenGlbObjects } from './glbHierarchy';
import { NO_MOVES } from './glbNodeMoves';
import { applyGlbNodeOverrides } from './glbNodeOverrides';
import type { GlbFrameSeats } from './glbFrameSeats';
import { writeGlbTransforms } from './glbTransformWriter';
import { hiddenGlbNodes, writeGlbVisibility } from './glbVisibility';
import { tagAsLoadedGlb, type LoadedGlbOptions } from '../../../resources/formats/glb/testing/loadedGlbTags';

export function buildTestGlbGraph(paths: readonly string[], options?: LoadedGlbOptions): THREE.Object3D {
  const root = new THREE.Object3D();
  root.name = 'Scene';
  for (const path of paths) {
    let node: THREE.Object3D = root;
    for (const segment of path.split('/')) {
      let next = node.children.find((c) => c.name === segment);
      if (!next) {
        next = new THREE.Mesh();
        next.name = segment;
        node.add(next);
      }
      node = next;
    }
  }
  tagAsLoadedGlb(root, options);
  return root;
}

/**
 * Adds Armature > Hip (a joint) > Sword to `root`, and tags the graph as a loaded glTF again. Godot
 * makes it Armature > Skeleton3D > a BoneAttachment3D for Hip, which holds Sword.
 */
export function addBoneRig(root: THREE.Object3D): { armature: THREE.Object3D; sword: THREE.Object3D } {
  const armature = Object.assign(new THREE.Group(), { name: 'Armature' });
  const hip = Object.assign(new THREE.Bone(), { name: 'Hip' });
  const sword = Object.assign(new THREE.Mesh(), { name: 'Sword' });
  hip.add(sword);
  armature.add(hip);
  root.add(armature);
  tagAsLoadedGlb(root);
  return { armature, sword };
}

/** Lays `overrides` over `root` as a mounted GLB does: the values, the transforms, then the visibility. */
export function overrideGlb(
  root: THREE.Object3D,
  overrides: readonly TscnNode[],
  entries = flattenGlbObjects(root),
  scene?: GlbFrameSeats
): void {
  applyGlbNodeOverrides(root, overrides, entries, undefined, scene);
  writeGlbTransforms(entries, overrides, NO_MOVES);
  writeGlbVisibility(root, entries, hiddenGlbNodes(root, entries, overrides), new Map());
}

export function worldVertex(mesh: THREE.SkinnedMesh, index: number) {
  return mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
}

/** Expects the sphere that three culls `mesh` by to hold each vertex that the mesh draws. */
export function expectCulledWhereDrawn(mesh: THREE.SkinnedMesh): void {
  if (!mesh.boundingSphere) mesh.computeBoundingSphere();
  const { center, radius } = mesh.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
  for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++)
    expect(worldVertex(mesh, i).distanceTo(center)).toBeLessThan(radius + 1e-6);
}

export function worldPosition(root: THREE.Object3D, name: string) {
  return root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).toArray();
}
