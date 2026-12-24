import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { GLTF_MODE_LINE_LOOP, GLTF_MODE_LINES } from '../../../godot/import/gltf';
import { restorePointAndLineMaterials } from './pointAndLineMaterials';
import { triangleGlb, type TriangleGlb } from './testing/triangleGlb';

const load = (options: TriangleGlb): Promise<GLTF> => new GLTFLoader().parseAsync(triangleGlb(options), '');

/** A glTF of one primitive that names the second of two materials. */
const loadNaming = (primitive: Record<string, unknown>): Promise<GLTF> => {
  const metallic = { pbrMetallicRoughness: { metallicFactor: 0.25 }, emissiveFactor: [0, 0, 1] };
  return load({ primitive: { ...primitive, material: 1 }, document: { materials: [{}, metallic] } });
};

const materialIn = (gltf: GLTF) => {
  const { scene } = gltf;
  const surface = scene.getObjectByProperty('isPoints', true) ?? scene.getObjectByProperty('isLine', true);
  return (surface as THREE.Points).material as THREE.MeshStandardMaterial;
};

describe('restorePointAndLineMaterials', () => {
  it.each([
    ['points', 0],
    ['lines', GLTF_MODE_LINES],
    ['a line loop', GLTF_MODE_LINE_LOOP],
    ['a line strip', 3],
  ])('gives %s the material that the primitive names', async (_label, mode) => {
    const gltf = await loadNaming({ mode });

    await restorePointAndLineMaterials(gltf.scene, gltf);

    expect(gltf.parser.associations.get(materialIn(gltf))).toEqual({ materials: 1 });
    expect(materialIn(gltf)).toMatchObject({ metalness: 0.25, emissive: new THREE.Color(0, 0, 1) });
  });

  it('keeps the vertex colours of a line', async () => {
    const gltf = await loadNaming({ mode: GLTF_MODE_LINES, attributes: { POSITION: 0, COLOR_0: 1 } });

    await restorePointAndLineMaterials(gltf.scene, gltf);

    expect(materialIn(gltf)).toMatchObject({ metalness: 0.25, vertexColors: true });
  });

  it('leaves a line whose primitive names no material as it is', async () => {
    const gltf = await load({ primitive: { mode: GLTF_MODE_LINES } });
    const loaded = materialIn(gltf);

    await restorePointAndLineMaterials(gltf.scene, gltf);

    expect(materialIn(gltf)).toBe(loaded);
  });
});
