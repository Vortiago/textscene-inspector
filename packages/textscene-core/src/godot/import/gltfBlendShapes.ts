import { jsonValueAsVariant } from '../variant/jsonVariant.js';
import { stringify } from '../variant/variantStringify.js';
import { isGltfJsonObject, targetCount, type GltfJsonObject } from './gltf.js';

export type BlendShapeIndices = Readonly<Record<string, number>>;

// gltf_document.cpp:1784-1799, importer_mesh.cpp:41-47 and mesh.cpp:1859-1872.
export function gltfBlendShapeIndices(mesh: GltfJsonObject): BlendShapeIndices | undefined {
  const primitives = mesh['primitives'];
  const first = Array.isArray(primitives) ? primitives[0] : undefined;
  const count = isGltfJsonObject(first) ? targetCount(first) : 0;
  if (count === 0) return undefined;

  const extras = mesh['extras'];
  const targetNames = isGltfJsonObject(extras) ? extras['targetNames'] : undefined;
  const indices: Record<string, number> = Object.create(null);
  for (let index = 0; index < count; index++) {
    const value = Array.isArray(targetNames) ? targetNames[index] : undefined;
    const name =
      typeof value === 'string' ? value : value === undefined ? '' : stringify(jsonValueAsVariant(value));
    const base = name ? name.replaceAll(':', '_') : `morph_${index}`;
    let candidate = base;
    for (let suffix = 2; Object.hasOwn(indices, candidate); suffix++) candidate = `${base} ${suffix}`;
    indices[candidate] = index;
  }
  return indices;
}
