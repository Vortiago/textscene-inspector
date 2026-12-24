import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { primitiveJsonOf } from './primitiveJson';

/** GLTFLoader draws points and lines with a copy that has the base map alone, and no link to the glTF. */
export async function restorePointAndLineMaterials(root: THREE.Object3D, gltf: GLTF): Promise<void> {
  const restored: Promise<void>[] = [];
  root.traverse((object) => {
    if (object instanceof THREE.Points || object instanceof THREE.Line)
      restored.push(restoreMaterial(object, gltf));
  });
  await Promise.all(restored);
}

async function restoreMaterial(surface: THREE.Points | THREE.Line, gltf: GLTF): Promise<void> {
  const index = primitiveJsonOf(surface, gltf)?.['material'];
  if (typeof index !== 'number') return;
  const triangles = new THREE.Mesh(surface.geometry, await gltf.parser.getDependency('material', index));
  gltf.parser.assignFinalMaterial(triangles);
  surface.material = triangles.material;
}
