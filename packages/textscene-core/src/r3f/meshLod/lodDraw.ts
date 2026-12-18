import type * as THREE from 'three';
import { surfaceLods, type SurfaceLod } from '../../resources/meshes/surfaceLods';
import { drawnCount, instancesOf } from '../frameProfile/drawnSurfaces';
import { renderUnderWay } from '../viewportRender/worldRender';

/** A geometry group: three's typings name it a `Group` (r187 `WebGLRenderLists.d.ts`). */
interface DrawGroup {
  start: number;
  count: number;
}

/** Written only by `drawLod`, and put back by `restoreLodDraw`, which three calls next. */
let swapped: THREE.BufferGeometry | null = null;
let swappedGroup: DrawGroup | null = null;
let rangeStart = 0;
let rangeCount = 0;
let groupStart = 0;
let groupCount = 0;

/**
 * Undefined for none, and for a draw of several surfaces at once, which has no one table to pick from.
 * @perFrame
 */
export function drawnSurfaceLods(
  geometry: THREE.BufferGeometry,
  group: DrawGroup | null
): readonly SurfaceLod[] | undefined {
  const tables = surfaceLods(geometry);
  if (!tables) return undefined;
  if (group) return tables[geometry.groups.indexOf(group as THREE.GeometryGroup)];
  return geometry.groups.length <= 1 ? tables[0] : undefined;
}

/**
 * Makes the next draw of `geometry`, and of `group` when three draws one, draw `lod`.
 * @perFrame
 */
export function drawLod(geometry: THREE.BufferGeometry, group: DrawGroup | null, lod: SurfaceLod): void {
  swapped = geometry;
  swappedGroup = group;
  rangeStart = geometry.drawRange.start;
  rangeCount = geometry.drawRange.count;
  geometry.drawRange.start = lod.start;
  geometry.drawRange.count = lod.count;
  if (!group) return;
  groupStart = group.start;
  groupCount = group.count;
  group.start = lod.start;
  group.count = lod.count;
}

/**
 * Gives the geometry its full surfaces back.
 * @perFrame
 */
export function restoreLodDraw(): void {
  if (!swapped) return;
  swapped.drawRange.start = rangeStart;
  swapped.drawRange.count = rangeCount;
  if (swappedGroup) {
    swappedGroup.start = groupStart;
    swappedGroup.count = groupCount;
  }
  swapped = null;
  swappedGroup = null;
}

/** Written only by `countLodSavings` and `noteLodSaving`, over one view draw, which never nests. */
let countedScene: THREE.Scene | null = null;
let savedPrimitives = 0;

/**
 * Counts the triangles each LOD leaves out of the colour draws of `scene`, until `endLodSavings`.
 * @perFrame
 */
export function countLodSavings(scene: THREE.Scene): void {
  countedScene = scene;
  savedPrimitives = 0;
}

/**
 * The triangles the LODs left out since `countLodSavings`, which Godot's monitor does not count.
 * @perFrame
 */
export function endLodSavings(): number {
  countedScene = null;
  return savedPrimitives;
}

/**
 * A probe capture of the counted scene is no draw of the view, so it notes nothing.
 * @perFrame
 */
export function noteLodSaving(
  scene: THREE.Scene,
  object: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  group: DrawGroup | null,
  lod: SurfaceLod
): void {
  if (scene !== countedScene || renderUnderWay()?.probeCapture) return;
  const full = drawnCount(geometry, group);
  savedPrimitives += (Math.floor(full / 3) - Math.floor(lod.count / 3)) * instancesOf(object, geometry);
}
