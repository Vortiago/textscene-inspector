import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { primitiveJsonOf } from './primitiveJson';
import { QUAD } from './testing/importedSurface';
import { surfaceGlb } from './testing/surfaceGlb.mjs';

async function loaded(): Promise<{ gltf: GLTF; mesh: THREE.Mesh }> {
  const gltf = await new GLTFLoader().parseAsync(
    surfaceGlb({ ...QUAD, targets: [{ POSITION: Array(12).fill(0) }] }),
    ''
  );
  let mesh: THREE.Mesh | undefined;
  gltf.scene.traverse((object) => (mesh ??= object instanceof THREE.Mesh ? object : undefined));
  if (!mesh) throw new Error('expected the GLB to load a mesh, found none');
  return { gltf, mesh };
}

describe('primitiveJsonOf', () => {
  it('reads the primitive a loaded mesh draws', async () => {
    const { gltf, mesh } = await loaded();

    expect(primitiveJsonOf(mesh, gltf)?.['targets']).toHaveLength(1);
  });

  it('reads none for a mesh GLTFLoader made from no primitive', async () => {
    const { gltf } = await loaded();

    expect(primitiveJsonOf(new THREE.Mesh(), gltf)).toBeUndefined();
  });

  it('reads none for a primitive index past the mesh (edge case)', async () => {
    const { gltf, mesh } = await loaded();
    gltf.parser.associations.set(mesh, { meshes: 0, primitives: 5 });

    expect(primitiveJsonOf(mesh, gltf)).toBeUndefined();
  });
});
