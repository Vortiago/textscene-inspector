import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { gltfObjects } from '../../../godot/import/gltf';
import { setShapeTangents } from '../../../shaders/spatial/shapeTangents';
import { primitiveJsonOf } from './primitiveJson';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** Each shape's `TANGENT` target, which GLTFLoader drops, added to the base's (`gltf_document.cpp:1856`). */
export async function addTargetTangents(root: THREE.Object3D, gltf: GLTF): Promise<void> {
  const surfaces = new Map<THREE.BufferGeometry, (number | undefined)[]>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || surfaces.has(object.geometry)) return;
    const accessors = gltfObjects(primitiveJsonOf(object, gltf)?.['targets']).map((target) =>
      typeof target['TANGENT'] === 'number' ? target['TANGENT'] : undefined
    );
    if (object.geometry.hasAttribute('tangent') && accessors.some((index) => index !== undefined))
      surfaces.set(object.geometry, accessors);
  });
  for (const [geometry, accessors] of surfaces)
    setShapeTangents(
      geometry,
      await Promise.all(accessors.map((index) => shapeOffsets(gltf, geometry, index)))
    );
}

/** A target without tangents moves none, so its shape keeps the base's. */
async function shapeOffsets(
  gltf: GLTF,
  geometry: THREE.BufferGeometry,
  accessor: number | undefined
): Promise<Attribute> {
  if (accessor !== undefined) return (await gltf.parser.getDependency('accessor', accessor)) as Attribute;
  return new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3), 3);
}
