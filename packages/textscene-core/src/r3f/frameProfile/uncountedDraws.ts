import type * as THREE from 'three';
import type { SurfaceLod } from '../../resources/meshes/surfaceLods';
import { drawnCount, instancesOf, primitivesOf, type DrawGroup, type DrawnSurfaces } from './drawnSurfaces';
import { renderUnderWay } from '../viewportRender/worldRender';
import { drawsOutsideList } from '../../shaders/pipeline/opaqueSurfaces';

/** Written only by `countUncountedDraws` and the notes, over one view draw, which never nests. */
let countedScene: THREE.Scene | null = null;
let countedTarget: THREE.WebGLRenderTarget | null = null;
let uncountedObjects = 0;
let uncountedPrimitives = 0;

/**
 * Starts the tally of what the colour draws of `scene` into `target` leave out, to `subtractUncountedDraws`.
 * @perFrame
 */
export function countUncountedDraws(scene: THREE.Scene, target: THREE.WebGLRenderTarget | null): void {
  countedScene = scene;
  countedTarget = target;
  uncountedObjects = 0;
  uncountedPrimitives = 0;
}

/**
 * Takes what the draws left out since `countUncountedDraws` off `counts`: Godot's monitor counts none of it.
 * @perFrame
 */
export function subtractUncountedDraws(counts: DrawnSurfaces): void {
  countedScene = null;
  counts.objects -= uncountedObjects;
  counts.primitives -= uncountedPrimitives;
}

/**
 * False for a probe capture, a prepass or a transmission pass: none is the view's colour draw.
 * @perFrame
 */
function isCountedDraw(renderer: THREE.WebGLRenderer, scene: THREE.Scene): boolean {
  if (scene !== countedScene || renderer.getRenderTarget() !== countedTarget) return false;
  return !drawsOutsideList() && !renderUnderWay()?.probeCapture;
}

/**
 * Notes the triangles `lod` leaves out of the draw. Call it before the LOD swaps the full range out.
 * @perFrame
 */
export function noteLodSaving(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  group: DrawGroup | null,
  lod: SurfaceLod
): void {
  if (!isCountedDraw(renderer, scene)) return;
  const full = drawnCount(geometry, group);
  uncountedPrimitives += (Math.floor(full / 3) - Math.floor(lod.count / 3)) * instancesOf(object, geometry);
}

/**
 * Notes a draw that the instance's cull skips, which Godot's cull leaves out of the render list.
 * @perFrame
 */
export function noteSkippedDraw(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  group: DrawGroup | null
): void {
  if (!isCountedDraw(renderer, scene)) return;
  const vertices = drawnCount(geometry, group);
  if (vertices <= 0) return;
  uncountedObjects += 1;
  uncountedPrimitives += primitivesOf(object, vertices) * instancesOf(object, geometry);
}
