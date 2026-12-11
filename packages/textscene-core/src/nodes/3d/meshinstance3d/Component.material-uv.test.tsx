import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnExternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { shaderTextOf, uniformLanes } from '../testing/surfaceUniforms';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { subResource } from '../../../testing/subResource';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const MeshInstance3D = registeredComponent('MeshInstance3D');

function makeNode(): TscnNode {
  const props: MeshInstance3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: 'M',
    surfaceMaterialOverrides: new Map(),
    mesh: 'SubResource("Box_1")',
    materialOverride: 'SubResource("Mat")',
  };
  return { rawProperties: {}, name: 'M', type: 'MeshInstance3D', children: [], properties: props };
}

function ext(id: string, path: string): TscnExternalResource {
  return { id, type: 'Texture2D', path };
}

async function renderUV(opts: {
  matData: Record<string, string | undefined>;
  externals: TscnExternalResource[];
  cached: Array<{ path: string; texture: THREE.Texture }>;
}) {
  const fake = createFakeResourceLoader();
  for (const { path, texture } of opts.cached) fake.textures.seed(path, texture);

  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[
          subResource('BoxMesh', 'Box_1', { size: 'Vector3(1, 1, 1)' }),
          subResource('StandardMaterial3D', 'Mat', opts.matData),
        ]}
        externalResources={opts.externals}
      >
        <MeshInstance3D node={makeNode()} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return findMesh(renderer.scene).material as THREE.Material;
}

const A_PATH = 'res://a.png';
const N_PATH = 'res://n.png';
const R_PATH = 'res://r.png';
const M_PATH = 'res://m.png';
const E_PATH = 'res://e.png';

function tex(): THREE.Texture {
  return new THREE.Texture();
}

/** The material of an albedo-textured surface with `matData` beside the albedo texture. */
function albedoMaterial(matData: Record<string, string>): Promise<THREE.Material> {
  return renderUV({
    matData: { albedo_texture: 'ExtResource("1")', ...matData },
    externals: [ext('1', A_PATH)],
    cached: [{ path: A_PATH, texture: tex() }],
  });
}

describe('StandardMaterial3D UV transforms', () => {
  it('writes uv1_scale.x=2 as the uv1_scale uniform', async () => {
    expect(uniformLanes(await albedoMaterial({ uv1_scale: 'Vector3(2, 1, 1)' }), 'uv1_scale')).toEqual([
      2, 1, 1,
    ]);
  });

  it('writes uv1_scale.y=3 as the uv1_scale uniform', async () => {
    expect(uniformLanes(await albedoMaterial({ uv1_scale: 'Vector3(1, 3, 1)' }), 'uv1_scale')).toEqual([
      1, 3, 1,
    ]);
  });

  it('keeps the z component of uv1_scale', async () => {
    expect(uniformLanes(await albedoMaterial({ uv1_scale: 'Vector3(2, 2, 5)' }), 'uv1_scale')).toEqual([
      2, 2, 5,
    ]);
  });

  it('writes uv1_offset.x=0.25 as the uv1_offset uniform', async () => {
    const material = await albedoMaterial({ uv1_offset: 'Vector3(0.25, 0, 0)' });
    expect(uniformLanes(material, 'uv1_offset')).toEqual([0.25, 0, 0]);
  });

  it('writes uv1_offset.y=0.25 unflipped, as the shader moves UV itself', async () => {
    const material = await albedoMaterial({ uv1_offset: 'Vector3(0, 0.25, 0)' });
    expect(uniformLanes(material, 'uv1_offset')).toEqual([0, 0.25, 0]);
  });

  it('writes uv1_scale = 0 as 0, not the default 1', async () => {
    expect(uniformLanes(await albedoMaterial({ uv1_scale: 'Vector3(0, 0, 1)' }), 'uv1_scale')).toEqual([
      0, 0, 1,
    ]);
  });

  it('writes a negative uv1_scale as negative, which flips the texture', async () => {
    const material = await albedoMaterial({ uv1_scale: 'Vector3(-1, -1, 1)' });
    expect(uniformLanes(material, 'uv1_scale')).toEqual([-1, -1, 1]);
  });

  it('reads every active texture map at the one transformed UV', async () => {
    const material = await renderUV({
      matData: {
        albedo_texture: 'ExtResource("1")',
        normal_enabled: 'true',
        normal_texture: 'ExtResource("2")',
        roughness_texture: 'ExtResource("3")',
        metallic_texture: 'ExtResource("4")',
        emission_enabled: 'true',
        emission: 'Color(1, 1, 1, 1)',
        emission_texture: 'ExtResource("5")',
        uv1_scale: 'Vector3(4, 4, 1)',
      },
      externals: [ext('1', A_PATH), ext('2', N_PATH), ext('3', R_PATH), ext('4', M_PATH), ext('5', E_PATH)],
      cached: [
        { path: A_PATH, texture: tex() },
        { path: N_PATH, texture: tex() },
        { path: R_PATH, texture: tex() },
        { path: M_PATH, texture: tex() },
        { path: E_PATH, texture: tex() },
      ],
    });
    const text = shaderTextOf(material);
    expect(text).toContain('UV = UV * uv1_scale.xy + uv1_offset.xy;');
    for (const sampler of ['albedo', 'normal', 'roughness', 'metallic', 'emission'])
      expect(text).toMatch(new RegExp(`texture\\(texture_${sampler}, base_uv\\)`));
  });
});
