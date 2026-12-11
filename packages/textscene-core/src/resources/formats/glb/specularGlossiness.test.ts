import * as THREE from 'three';
import type { GLTFParser } from 'three/addons/loaders/GLTFLoader.js';
import { recordGodotFormat, recordedGodotFormat } from '../../textures/sourceColorSpace';
import { convertingSpecularGlossiness } from './specularGlossiness';
import { describe, expect, it } from 'vitest';
import { createGLBMesh } from './glbProcessing';
import { NO_SIDECAR } from './testing/noSidecar';
import { triangleGlb } from './testing/triangleGlb';

const extension = 'KHR_materials_pbrSpecularGlossiness';
const factors = { diffuseFactor: [0.8, 0.2, 0.2, 0.4], glossinessFactor: 0.75 };

function materialGlb(specGloss: object, material: object = {}) {
  return triangleGlb({
    extensionsUsed: [extension],
    extensionsRequired: [extension],
    material: { ...material, extensions: { [extension]: specGloss } },
  });
}

async function loadMaterial(bytes: ArrayBuffer, rules: 'godot-importer' | 'three-loader' = 'godot-importer') {
  const root = await createGLBMesh(bytes, { ...NO_SIDECAR, extensionRules: rules });
  const mesh = root.getObjectByProperty('isMesh', true) as THREE.Mesh;
  return mesh.material as THREE.MeshStandardMaterial;
}

describe('a specular-glossiness GLB', () => {
  it('imports the linear diffuse colour, alpha and glossiness of a required extension', async () => {
    const m = await loadMaterial(materialGlb(factors, { alphaMode: 'BLEND' }));
    expect([m.color.toArray(), m.opacity, m.roughness, m.metalness]).toEqual([[0.8, 0.2, 0.2], 0.4, 0.25, 0]);
  });

  it.each([
    [-1, 1],
    [2, 0],
  ] as const)('clamps the glossiness scalar %s', async (glossinessFactor, roughness) => {
    const material = await loadMaterial(materialGlb({ glossinessFactor }));
    expect(material.roughness).toBe(roughness);
  });

  it('imports the diffuse factor through the unlit material path', async () => {
    const bytes = triangleGlb({
      extensionsUsed: [extension, 'KHR_materials_unlit'],
      material: {
        extensions: { [extension]: factors, KHR_materials_unlit: {} },
        doubleSided: true,
      },
    });
    const material = await loadMaterial(bytes);
    expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(material.color.toArray()).toEqual(factors.diffuseFactor.slice(0, 3));
    expect(material.side).toBe(THREE.DoubleSide);
  });

  it('skips the metallic-roughness fallback, including texture references', async () => {
    const m = await loadMaterial(
      materialGlb(
        {},
        {
          pbrMetallicRoughness: {
            baseColorFactor: [0.5, 0.5, 0.5, 0.5],
            roughnessFactor: 0.25,
            metallicFactor: 0.5,
            baseColorTexture: { index: 55 },
            metallicRoughnessTexture: { index: 66 },
          },
        }
      )
    );
    expect(m.color.toArray()).toEqual([1, 1, 1]);
    expect(m).toMatchObject({
      opacity: 1,
      roughness: 1,
      metalness: 0,
      map: null,
      roughnessMap: null,
      metalnessMap: null,
    });
  });

  it('leaves the metallic-roughness fallback in effect under the three loader rules', async () => {
    const m = await loadMaterial(
      materialGlb(factors, { pbrMetallicRoughness: { metallicFactor: 0.9 } }),
      'three-loader'
    );
    expect([m.color.toArray(), m.roughness, m.metalness]).toEqual([[1, 1, 1], 1, 0.9]);
  });

  it.each([{ diffuseFactor: [1, 1, 1] }, { specularFactor: [1, 1, 1, 1] }])(
    'refuses an invalid factor length %o',
    async (value) => {
      await expect(loadMaterial(materialGlb(value))).rejects.toThrow(/glTF:.*Factor/);
    }
  );
});

function texel(r: number, g: number, b: number, a = 255) {
  return new THREE.DataTexture(Uint8Array.of(r, g, b, a), 1, 1);
}

async function withTextures(
  def: object,
  material: THREE.MeshStandardMaterial,
  specular: THREE.Texture,
  sampler: object = {}
) {
  const parser = {
    json: {
      materials: [{ extensions: { [extension]: def } }],
      textures: [{ sampler: 0 }, {}],
      samplers: [sampler],
    },
    loadMaterial: async () => material,
    getDependency: async (_type: string, index: number) => (index === 0 ? material.map : specular),
  } as unknown as GLTFParser;
  const plugin = convertingSpecularGlossiness(parser);
  await plugin.beforeRoot?.();
  return (await plugin.loadMaterial?.(0)) ?? material;
}

describe('the textures of a specular-glossiness material', () => {
  const both = { diffuseTexture: { index: 0 }, specularGlossinessTexture: { index: 1 } };

  it('writes the converted colour into the diffuse image’s luminance channel', async () => {
    const diffuse = recordGodotFormat(texel(64, 64, 64), 'Lum8');
    const material = new THREE.MeshStandardMaterial({ map: diffuse });
    await withTextures(both, material, texel(255, 0, 0));
    expect(Array.from((material.map as THREE.DataTexture).image.data as Uint8Array)).toEqual([
      254, 254, 254, 255,
    ]);
    expect(material.map!.colorSpace).toBe(THREE.NoColorSpace);
    expect(material.roughnessMap).toBeNull();
    expect(material.metalnessMap).toBeTruthy();
  });

  it('preserves the two raw channels of a BC5 diffuse image after decompression', async () => {
    const diffuse = recordGodotFormat(texel(64, 128, 0), 'RGTC RedGreen8');
    const material = new THREE.MeshStandardMaterial({ map: diffuse });
    await withTextures(both, material, texel(0, 0, 255));
    expect(Array.from((material.map as THREE.DataTexture).image.data as Uint8Array)).toEqual([0, 0, 0, 255]);
    expect(recordedGodotFormat(material.map!)).toBe('RedGreen');
    expect(material.map!.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('shares the rough-metal image and uses the diffuse sampler for both images', async () => {
    const diffuse = texel(128, 64, 32);
    diffuse.wrapS = THREE.RepeatWrapping;
    diffuse.wrapT = THREE.ClampToEdgeWrapping;
    diffuse.magFilter = THREE.LinearFilter;
    diffuse.minFilter = THREE.NearestFilter;
    const material = new THREE.MeshStandardMaterial({ map: diffuse });
    await withTextures(both, material, texel(192, 155, 47, 128), {
      wrapS: 10497,
      wrapT: 33071,
      minFilter: 9728,
    });
    expect(material.roughnessMap).toBe(material.metalnessMap);
    expect(material.roughnessMap).toMatchObject({
      magFilter: THREE.NearestFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      colorSpace: THREE.NoColorSpace,
    });
    expect(material.map).toMatchObject({
      magFilter: THREE.NearestFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      colorSpace: THREE.SRGBColorSpace,
    });
    expect(diffuse.wrapS).toBe(THREE.RepeatWrapping);
  });

  it.each([33071, 33648])('repeats both axes when wrapS is %s and wrapT repeats', async (wrapS) => {
    const diffuse = texel(64, 128, 0);
    diffuse.wrapS = wrapS === 33071 ? THREE.ClampToEdgeWrapping : THREE.MirroredRepeatWrapping;
    diffuse.wrapT = THREE.RepeatWrapping;
    const material = new THREE.MeshStandardMaterial({ map: diffuse });
    await withTextures(both, material, texel(64, 128, 192), { wrapS, wrapT: 10497 });
    expect([material.map!.wrapS, material.map!.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
  });

  it('applies the declared diffuse sampler to emission when the diffuse image cannot load', async () => {
    const material = new THREE.MeshStandardMaterial({ emissiveMap: texel(64, 128, 192) });
    await withTextures(both, material, texel(0, 0, 0), { minFilter: 9728, wrapT: 33648 });
    expect(material.emissiveMap).toMatchObject({
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });
  });

  it('uses the default material sampler for an emission map without a diffuse texture', async () => {
    const emission = texel(128, 64, 32);
    const material = new THREE.MeshStandardMaterial({ emissiveMap: emission });
    await withTextures({}, material, texel(0, 0, 0));
    expect(material.emissiveMap).toMatchObject({
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
    });
    expect(emission.magFilter).toBe(THREE.NearestFilter);
  });
});
