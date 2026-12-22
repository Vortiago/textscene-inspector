/**
 * An ArrayMesh's box as the rendering server holds it: its `custom_aabb`, or else the merge of its
 * surfaces' stored `aabb` (`mesh.cpp:1696-1704`, `mesh_storage.cpp:705-712`).
 */

import { parseNonEmptyAabb, parseOptionalAabb } from '../../../parser/valueParsers.js';
import { dropTrailingComma, splitTopLevel } from '../../../godot/string/string.js';
import { EMPTY_AABB, mergeAabb, type Aabb } from '../../../godot/math/aabb.js';
import { iterateSurfaceBlocks, readAabb, type SurfaceAabb } from './surfaceFields.js';

/** A saved surface keeps its own box when it has no bone boxes (mesh_storage.cpp:725-810). */
export function storedSkinBounds(block: string, stored = readAabb(block)) {
  const raw = /"bone_aabbs"\s*:\s*(?:Array\[AABB\]\(\s*)?\[([^\]]*)\]/.exec(block)?.[1] ?? '';
  const bones = dropTrailingComma(splitTopLevel(raw)).map(
    (value) => parseOptionalAabb(value, 'bone_aabbs') ?? EMPTY_AABB
  );
  return { surface: surfaceAabb(stored), bones };
}

/** The box of the ArrayMesh whose properties are `properties`. A mesh with no surfaces is `AABB()`. */
export function arrayMeshAabb(properties: Readonly<Record<string, string>>): Aabb {
  const custom = parseNonEmptyAabb(properties['custom_aabb'], 'custom_aabb');
  if (custom) return custom;
  const surfacesRaw = properties['_surfaces'];
  if (!surfacesRaw) return EMPTY_AABB;
  let merged: Aabb | null = null;
  for (const block of iterateSurfaceBlocks(surfacesRaw)) {
    const surface = surfaceAabb(readAabb(block));
    merged = merged ? mergeAabb(merged, surface) : surface;
  }
  return merged ?? EMPTY_AABB;
}

/** A surface's stored `aabb`, or `AABB()` where it stores none (`mesh.cpp:1609`). */
export function surfaceAabb(stored: SurfaceAabb | undefined): Aabb {
  if (!stored) return EMPTY_AABB;
  const [px, py, pz] = stored.position;
  const [sx, sy, sz] = stored.size;
  return { position: { x: px, y: py, z: pz }, size: { x: sx, y: sy, z: sz } };
}
