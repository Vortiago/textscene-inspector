import * as THREE from 'three';
import { warn } from '@textscene/utils/logger';
import { OccluderBvh } from '../../godot/rendering/occlusion/occluderBvh';
import type { RayTarget } from '../../godot/rendering/occlusion/raycastBuffer';
import type { OccluderMesh } from '../../godot/scene/occluder';
import type { JobRunner } from '../../resources/textures/proceduralBuilds';
import type { WorkCount } from '../../resources/workCount';
import { isAbortError } from '../../workers/localJob';
import { traceSharedJob } from '../../scene/jobStore';
import { visibleInTree } from '../visibleInTree';

/** An OccluderInstance3D: its occluder's mesh, under its node's object. */
export interface SceneOccluder {
  readonly mesh: OccluderMesh;
  readonly object: THREE.Object3D;
  /** Builds the BVH off the frame. */
  readonly jobs: JobRunner;
  /** Called when a BVH arrives, so the next frame casts against it. */
  readonly onBuilt: () => void;
  /** The view's work, which counts each build so a capture waits for the BVH; null outside a view. */
  readonly work: WorkCount | null;
  /** The root viewport culls by occlusion, so the first build starts at once, not at a view's first cull. */
  readonly isCulledByRoot: boolean;
}

/** One occluder's triangles in world space, as of the pose its last build asked for. */
interface PlacedOccluder {
  readonly occluder: SceneOccluder;
  /** The last BVH that arrived, which the cast uses until a newer one arrives. */
  bvh: OccluderBvh | null;
  readonly requestedAt: THREE.Matrix4;
  isRequested: boolean;
  /** The build under way, which a newer pose waits for (raycast_occlusion_cull.cpp:410-416). */
  build: AbortController | null;
  /** Ends the view's count of the build under way, written only by `startBuild`. */
  endWork: () => void;
  isEnabled: boolean;
}

/** One BVH per occluder, built as a job, where Godot builds one per scenario in a thread (ADR-0124). */
export class SceneOccluders implements RayTarget {
  readonly placed: PlacedOccluder[] = [];

  /**
   * Builds each occluder that moved, and takes each one's visibility (renderer_scene_cull.cpp:1078).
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
  if (!placed.isEnabled || mesh.indices.length < 3 || placed.build) return;
  if (placed.isRequested && placed.requestedAt.equals(object.matrixWorld)) return;
  startBuild(placed);
}

/** @notPerFrame it runs only when an occluder loads or moves */
function startBuild(placed: PlacedOccluder): void {
  const { mesh, object, jobs, onBuilt, work } = placed.occluder;
  placed.requestedAt.copy(object.matrixWorld);
  placed.isRequested = true;
  const build = new AbortController();
  placed.build = build;
  const endWork = work?.begin() ?? noWork;
  placed.endWork = endWork;
  const input = {
    vertices: mesh.vertices,
    indices: mesh.indices,
    transform: Float64Array.from(object.matrixWorld.elements),
  };
  const trace = traceSharedJob(undefined, 'occluder-bvh', input);
  jobs.run('occluder-bvh', input, build.signal, trace).then(
    (built) => {
      endWork();
      if (build.signal.aborted) return;
      placed.build = null;
      placed.bvh = new OccluderBvh(built);
      onBuilt();
    },
    (error: unknown) => {
      endWork();
      placed.build = null;
      if (!isAbortError(error)) warn('[Occlusion] Unable to build an occluder BVH', error);
    }
  );
}

/** @notPerFrame it runs only when an occluder leaves */
function stopBuild(placed: PlacedOccluder): void {
  placed.build?.abort();
  placed.endWork();
}

function noWork(): void {}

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
  const placed: PlacedOccluder = {
    occluder,
    bvh: null,
    requestedAt: new THREE.Matrix4(),
    isRequested: false,
    build: null,
    endWork: noWork,
    isEnabled: false,
  };
  occluders.placed.push(placed);
  if (occluder.isCulledByRoot) {
    occluder.object.updateWorldMatrix(true, false);
    placeOccluder(placed);
  }
  return () => {
    stopBuild(placed);
    occluders.placed.splice(occluders.placed.indexOf(placed), 1);
    if (occluders.placed.length === 0) scenes.delete(scene);
  };
}
