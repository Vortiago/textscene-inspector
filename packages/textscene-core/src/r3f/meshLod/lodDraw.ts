import type * as THREE from 'three';
import { surfaceIndexOf } from '../../shaders/pipeline/surfaceIndex';
import { surfaceLods, type SurfaceLod } from '../../resources/meshes/surfaceLods';
import type { DrawGroup } from '../frameProfile/drawnSurfaces';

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
