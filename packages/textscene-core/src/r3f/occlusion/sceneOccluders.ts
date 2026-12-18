import * as THREE from 'three';
import { OccluderBvh } from '../../godot/rendering/occlusion/occluderBvh';
import type { RayTarget } from '../../godot/rendering/occlusion/raycastBuffer';
import type { OccluderMesh } from '../../godot/scene/occluder';
import { visibleInTree } from '../visibleInTree';

/** An OccluderInstance3D: its occluder's mesh, under its node's object. */
export interface SceneOccluder {
  readonly mesh: OccluderMesh;
  readonly object: THREE.Object3D;
}

/** One occluder's triangles in world space, as of the pose they were built at. */
interface PlacedOccluder {
  readonly occluder: SceneOccluder;
  bvh: OccluderBvh | null;
  readonly builtAt: THREE.Matrix4;
  isEnabled: boolean;
}

/** One BVH per occluder, not Embree's one per scenario: moving or hiding one rebuilds no other. */
export class SceneOccluders implements RayTarget {
  readonly placed: PlacedOccluder[] = [];

  /**
   * Rebuilds each occluder that moved, and takes each one's visibility (renderer_scene_cull.cpp:1078).
   * @perFrame
   */
  update(): void {
    this.placed.forEach(placeOccluder);
  }

  /** @perFrame */
  closestHit(origin: ArrayLike<number>, direction: ArrayLike<number>, near: number, far: number): number {
    let nearest = far;
    for (let i = 0; i < this.placed.length; i++) {
      const { isEnabled, bvh } = this.placed[i]!;
      if (isEnabled && bvh) nearest = bvh.closestHit(origin, direction, near, nearest);
    }
    return nearest;
  }
}

/** @perFrame */
function placeOccluder(placed: PlacedOccluder): void {
  const { mesh, object } = placed.occluder;
  placed.isEnabled = visibleInTree(object);
  if (!placed.isEnabled || mesh.indices.length < 3) return;
  if (placed.bvh && placed.builtAt.equals(object.matrixWorld)) return;
  placed.builtAt.copy(object.matrixWorld);
  placed.bvh = new OccluderBvh(worldVertices(mesh.vertices, object.matrixWorld), mesh.indices);
}

/** @notPerFrame it runs only when an occluder moves */
function worldVertices(local: Float32Array, matrixWorld: THREE.Matrix4): Float32Array {
  const world = new Float32Array(local.length);
  const vertex = new THREE.Vector3();
  for (let at = 0; at < local.length; at += 3) {
    vertex.fromArray(local, at).applyMatrix4(matrixWorld).toArray(world, at);
  }
  return world;
}

/** Written only by `registerOccluder`. A scene leaves it with its last occluder. */
// eslint-disable-next-line no-restricted-syntax -- a scene's last occluder deletes its entry
const scenes = new WeakMap<THREE.Scene, SceneOccluders>();

/**
 * The occluders of `scene`, or null for none.
 * @perFrame
 */
export function sceneOccluders(scene: THREE.Scene): SceneOccluders | null {
  return scenes.get(scene) ?? null;
}

/** Adds `occluder` to `scene` until the returned function runs. */
export function registerOccluder(scene: THREE.Scene, occluder: SceneOccluder): () => void {
  const occluders = scenes.get(scene) ?? new SceneOccluders();
  scenes.set(scene, occluders);
  const placed: PlacedOccluder = { occluder, bvh: null, builtAt: new THREE.Matrix4(), isEnabled: false };
  occluders.placed.push(placed);
  return () => {
    occluders.placed.splice(occluders.placed.indexOf(placed), 1);
    if (occluders.placed.length === 0) scenes.delete(scene);
  };
}
