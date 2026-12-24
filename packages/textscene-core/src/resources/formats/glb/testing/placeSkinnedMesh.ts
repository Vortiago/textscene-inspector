import type * as THREE from 'three';
import { tagMeshInstances } from '../meshInstances';
import { placeSkinnedMeshInSkeletonSpace } from '../skinnedMeshSpace';

/** Places `mesh` as the loader does, which first tags it as the object of a MeshInstance3D. */
export function placeSkinnedMesh(mesh: THREE.SkinnedMesh): void {
  tagMeshInstances(mesh, new Map([[mesh, { nodes: 0, meshes: 0, primitives: 0 }]]));
  placeSkinnedMeshInSkeletonSpace(mesh, new Map());
}
