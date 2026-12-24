import { gltfObjectAt, gltfObjects, isGltfJsonObject, targetCount, type GltfJsonObject } from './gltf.js';

const TRANSFORM_PATHS: ReadonlySet<unknown> = new Set(['translation', 'rotation', 'scale']);

// gltf_document.cpp:3838-3841
function hasBlendShapes(json: GltfJsonObject, node: number): boolean {
  const mesh = gltfObjectAt(json['meshes'], Number(gltfObjectAt(json['nodes'], node)?.['mesh']));
  return targetCount(gltfObjects(mesh?.['primitives'])[0]) > 0;
}

// gltf_document.cpp:5463-5520
/** The accessor of the key times of each channel of `animation` that counts in the length of its clip. */
export function keyTimeAccessors(
  json: GltfJsonObject,
  animation: GltfJsonObject,
  sceneNodes: ReadonlySet<number>
): number[] {
  return gltfObjects(animation['channels']).flatMap(({ sampler, target }) => {
    if (!isGltfJsonObject(target)) return [];
    const { node, path } = target;
    if (typeof node !== 'number' || !sceneNodes.has(node)) return [];
    if (!TRANSFORM_PATHS.has(path) && !(path === 'weights' && hasBlendShapes(json, node))) return [];
    const input = gltfObjectAt(animation['samplers'], Number(sampler))?.['input'];
    return typeof input === 'number' ? [input] : [];
  });
}
