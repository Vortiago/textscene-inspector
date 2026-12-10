import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { findMesh } from '../testing/reactThreeTestInstance';
import type { TscnExternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { subResource } from '../../../testing/subResource';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { samplerTextures } from '../testing/surfaceUniforms';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const MeshInstance3D = registeredComponent('MeshInstance3D');

/** Godot slot → the `.tres` property, the ext id, the path and the sampler uniform. */
const SLOTS = [
  ['albedo_texture', '1_alb', 'res://textures/alb.png', 'texture_albedo', THREE.SRGBColorSpace],
  ['emission_texture', '2_emi', 'res://textures/emi.png', 'texture_emission', THREE.SRGBColorSpace],
  ['normal_texture', '3_nrm', 'res://textures/nrm.png', 'texture_normal', THREE.NoColorSpace],
  ['roughness_texture', '4_rgh', 'res://textures/rgh.png', 'texture_roughness', THREE.NoColorSpace],
  ['metallic_texture', '5_mtl', 'res://textures/mtl.png', 'texture_metallic', THREE.NoColorSpace],
  ['ao_texture', '6_ao', 'res://textures/ao.png', 'texture_ambient_occlusion', THREE.NoColorSpace],
  ['heightmap_texture', '7_hgt', 'res://textures/hgt.png', 'texture_heightmap', THREE.NoColorSpace],
] as const;

/** As the loader hands them out: one shared entry per path, tagged sRGB. */
function loaded(): THREE.Texture {
  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = false;
  return texture;
}

const SHARED = new Map<string, THREE.Texture>(SLOTS.map(([, , path]) => [path, loaded()]));

const MATERIAL: Record<string, string> = {
  emission_enabled: 'true',
  normal_enabled: 'true',
  ao_enabled: 'true',
  heightmap_enabled: 'true',
  ...Object.fromEntries(SLOTS.map(([slot, id]) => [slot, `ExtResource("${id}")`])),
};

const EXTERNALS: TscnExternalResource[] = SLOTS.map(([, id, path]) => ({
  id,
  type: 'Texture2D',
  path,
}));

async function renderMaterial(): Promise<THREE.Material> {
  const fake = createFakeResourceLoader();
  for (const [path, texture] of SHARED) fake.textures.seed(path, texture);

  const properties: MeshInstance3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: 'M',
    mesh: 'SubResource("Box_1")',
    materialOverride: 'SubResource("Mat")',
    surfaceMaterialOverrides: new Map(),
  };
  const node: TscnNode = { rawProperties: {}, name: 'M', type: 'MeshInstance3D', children: [], properties };

  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[
          subResource('BoxMesh', 'Box_1', { size: 'Vector3(1, 1, 1)' }),
          subResource('StandardMaterial3D', 'Mat', MATERIAL),
        ]}
        externalResources={EXTERNALS}
      >
        <MeshInstance3D node={node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return findMesh(renderer.scene).material as THREE.Material;
}

describe('MeshInstance3D — each slot binds in Godot’s colour space', () => {
  it.each(SLOTS.map(([slot, , , sampler, colorSpace]) => [slot, sampler, colorSpace]))(
    '%s → %s',
    async (_slot, sampler, colorSpace) => {
      const material = await renderMaterial();
      expect(samplerTextures(material, sampler).map((texture) => texture.colorSpace)).toEqual([colorSpace]);
    }
  );

  it('binds copies only, leaving every shared cache entry on its own tag', async () => {
    // `useResource` hands the same texture to every consumer of a path, and one
    // of them may legitimately be sampling it as an albedo.
    await renderMaterial();
    for (const texture of SHARED.values()) {
      expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    }
  });
});
