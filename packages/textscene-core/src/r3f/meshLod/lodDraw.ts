import type * as THREE from 'three';
import { surfaceIndexOf } from '../../shaders/pipeline/surfaceIndex';
import { surfaceLods, type SurfaceLod } from '../../resources/meshes/surfaceLods';
import type { DrawGroup } from '../frameProfile/drawnSurfaces';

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
  if (group) return tables[surfaceIndexOf(geometry.groups, group as THREE.GeometryGroup)];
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
