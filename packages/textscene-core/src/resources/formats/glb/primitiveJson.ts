import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { gltfObjects, type GltfJsonObject } from '../../../godot/import/gltf';

/** The glTF primitive a loaded mesh draws, or undefined for an object GLTFLoader made from none. */
export function primitiveJsonOf(mesh: THREE.Mesh, gltf: GLTF): GltfJsonObject | undefined {
  const { meshes, primitives } = gltf.parser.associations.get(mesh) ?? {};
  if (meshes === undefined || primitives === undefined) return undefined;
  return gltfObjects(gltfObjects(gltf.parser.json['meshes'])[meshes]?.['primitives'])[primitives];
}
