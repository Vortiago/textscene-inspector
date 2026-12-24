import type * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { gltfObjectAt, type GltfJsonObject } from '../../../godot/import/gltf';

/** The glTF primitive a loaded surface draws, or undefined for an object GLTFLoader made from none. */
export function primitiveJsonOf(surface: THREE.Object3D, gltf: GLTF): GltfJsonObject | undefined {
  const { meshes, primitives } = gltf.parser.associations.get(surface) ?? {};
  if (meshes === undefined || primitives === undefined) return undefined;
  return gltfObjectAt(gltfObjectAt(gltf.parser.json['meshes'], meshes)?.['primitives'], primitives);
}
