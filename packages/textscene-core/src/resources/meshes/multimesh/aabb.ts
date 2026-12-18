/** A MultiMesh's box as `multimesh_get_aabb` returns it (`mesh_storage.cpp:2233-2245`). No THREE. */

import {
  EMPTY_AABB,
  mergeAabbInto,
  transformAabb,
  transformAabbInto,
  type Aabb,
} from '../../../godot/math/aabb.js';
import { TRANSFORM_FLOATS, type MultiMeshBox } from './types.js';

/**
 * The box of a MultiMesh whose mesh has the box `meshAabb`: its custom box, else its mesh's box under
 * each bounded transform, merged. Null while the mesh's box is unknown and the result needs it.
 */
export function multiMeshAabb(multiMesh: MultiMeshBox, meshAabb: Aabb | null): Aabb | null {
  if (multiMesh.customAabb) return multiMesh.customAabb;
  const transforms = multiMesh.boundedTransforms;
  if (transforms.length === 0) return EMPTY_AABB;
  if (!meshAabb) return null;
  const merged = transformAabb(transforms, meshAabb);
  const transformed = transformAabb(transforms, meshAabb);
  for (let at = TRANSFORM_FLOATS; at < transforms.length; at += TRANSFORM_FLOATS)
    mergeAabbInto(merged, transformAabbInto(transformed, transforms, at, meshAabb));
  return merged;
}
