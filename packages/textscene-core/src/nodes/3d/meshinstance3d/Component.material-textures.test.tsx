import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { findMesh } from '../testing/reactThreeTestInstance';
import { albedoHex, samplerTextures, uniformScalar } from '../testing/surfaceUniforms';
import { MAGENTA_HEX } from './testing/magenta';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import type { TscnExternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { subResource } from '../../../testing/subResource';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const MeshInstance3D = registeredComponent('MeshInstance3D');

function makeNode(properties: Partial<MeshInstance3DProperties> = {}): TscnNode {
  const props: MeshInstance3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: properties.name ?? 'M',
    surfaceMaterialOverrides: properties.surfaceMaterialOverrides ?? new Map(),
    mesh: properties.mesh ?? 'SubResource("Box_1")',
    materialOverride: properties.materialOverride ?? 'SubResource("Mat")',
    ...properties,
  };
  return { rawProperties: {}, name: props.name, type: 'MeshInstance3D', children: [], properties: props };
}

const TEXTURE_PATH = 'res://textures/albedo.png';
const NORMAL_PATH = 'res://textures/normal.png';
const ROUGHNESS_PATH = 'res://textures/rough.png';
const METALLIC_PATH = 'res://textures/metal.png';
const EMISSION_PATH = 'res://textures/emit.png';
const HEIGHT_PATH = 'res://textures/height.png';

function extRef(id: string, path: string): TscnExternalResource {
  return { id, type: 'Texture2D', path };
}

async function renderWithTexture(opts: {
  matData: Record<string, string | undefined>;
  externals: TscnExternalResource[];
  cached?: Array<{ path: string; texture: THREE.Texture | 'missing' }>;
}) {
  const fake = createFakeResourceLoader();
  for (const { path, texture } of opts.cached ?? []) {
    fake.textures.seed(path, texture === 'missing' ? null : texture);
  }

  const node = makeNode();
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[
          subResource('BoxMesh', 'Box_1', { size: 'Vector3(1, 1, 1)' }),
          subResource('StandardMaterial3D', 'Mat', opts.matData),
        ]}
        externalResources={opts.externals}
      >
        <MeshInstance3D node={node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return renderer;
}

type Renderer = Awaited<ReturnType<typeof renderWithTexture>>;

const drawnMaterial = (renderer: Renderer) => findMesh(renderer.scene).material as THREE.Material;

/** The textures the sampler uniform `sampler` of the drawn material reads. */
const boundTo = (renderer: Renderer, sampler: string) => samplerTextures(drawnMaterial(renderer), sampler);

function makeTexture(): THREE.Texture {
  const t = new THREE.Texture();
  t.needsUpdate = false;
  return t;
}

describe('StandardMaterial3D textures', () => {
  it('binds a loaded albedo_texture to texture_albedo', async () => {
    const renderer = await renderWithTexture({
      matData: { albedo_texture: 'ExtResource("1_tex")' },
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: makeTexture() }],
    });
    expect(boundTo(renderer, 'texture_albedo')).toHaveLength(1);
  });

  it('draws the magenta placeholder for a missing albedo_texture', async () => {
    const renderer = await renderWithTexture({
      matData: { albedo_texture: 'ExtResource("1_tex")' },
      externals: [extRef('1_tex', TEXTURE_PATH)],
      cached: [{ path: TEXTURE_PATH, texture: 'missing' }],
    });
    expect(albedoHex(drawnMaterial(renderer))).toBe(MAGENTA_HEX);
  });

  it('binds a loaded normal_texture to texture_normal', async () => {
    const renderer = await renderWithTexture({
      matData: { normal_enabled: 'true', normal_texture: 'ExtResource("2_nrm")' },
      externals: [extRef('2_nrm', NORMAL_PATH)],
      cached: [{ path: NORMAL_PATH, texture: makeTexture() }],
    });
    expect(boundTo(renderer, 'texture_normal')).toHaveLength(1);
  });

  it('binds a loaded heightmap_texture to texture_heightmap', async () => {
    const renderer = await renderWithTexture({
      matData: {
        heightmap_enabled: 'true',
        heightmap_texture: 'ExtResource("6_hgt")',
        heightmap_scale: '0.3',
      },
      externals: [extRef('6_hgt', HEIGHT_PATH)],
      cached: [{ path: HEIGHT_PATH, texture: makeTexture() }],
    });
    expect(boundTo(renderer, 'texture_heightmap')).toHaveLength(1);
  });

  it('writes normal_scale=2.0 as the normal_scale uniform', async () => {
    const renderer = await renderWithTexture({
      matData: {
        normal_enabled: 'true',
        normal_texture: 'ExtResource("2_nrm")',
        normal_scale: '2.0',
      },
      externals: [extRef('2_nrm', NORMAL_PATH)],
      cached: [{ path: NORMAL_PATH, texture: makeTexture() }],
    });
    expect(uniformScalar(drawnMaterial(renderer), 'normal_scale')).toBe(2);
  });

  it('binds a loaded roughness_texture to texture_roughness', async () => {
    const renderer = await renderWithTexture({
      matData: { roughness_texture: 'ExtResource("3_r")' },
      externals: [extRef('3_r', ROUGHNESS_PATH)],
      cached: [{ path: ROUGHNESS_PATH, texture: makeTexture() }],
    });
    expect(boundTo(renderer, 'texture_roughness')).toHaveLength(1);
  });

  it('binds a loaded metallic_texture to texture_metallic', async () => {
    const renderer = await renderWithTexture({
      matData: { metallic_texture: 'ExtResource("4_m")' },
      externals: [extRef('4_m', METALLIC_PATH)],
      cached: [{ path: METALLIC_PATH, texture: makeTexture() }],
    });
    expect(boundTo(renderer, 'texture_metallic')).toHaveLength(1);
  });

  it('binds a loaded emission_texture to texture_emission', async () => {
    const renderer = await renderWithTexture({
      matData: {
        emission_enabled: 'true',
        emission: 'Color(1, 1, 1, 1)',
        emission_texture: 'ExtResource("5_e")',
      },
      externals: [extRef('5_e', EMISSION_PATH)],
      cached: [{ path: EMISSION_PATH, texture: makeTexture() }],
    });
    expect(boundTo(renderer, 'texture_emission')).toHaveLength(1);
  });

  it('binds all five texture slots when all are present', async () => {
    const renderer = await renderWithTexture({
      matData: {
        albedo_texture: 'ExtResource("1_t")',
        normal_enabled: 'true',
        normal_texture: 'ExtResource("2_n")',
        roughness_texture: 'ExtResource("3_r")',
        metallic_texture: 'ExtResource("4_m")',
        emission_enabled: 'true',
        emission: 'Color(1, 1, 1, 1)',
        emission_texture: 'ExtResource("5_e")',
      },
      externals: [
        extRef('1_t', TEXTURE_PATH),
        extRef('2_n', NORMAL_PATH),
        extRef('3_r', ROUGHNESS_PATH),
        extRef('4_m', METALLIC_PATH),
        extRef('5_e', EMISSION_PATH),
      ],
      cached: [
        { path: TEXTURE_PATH, texture: makeTexture() },
        { path: NORMAL_PATH, texture: makeTexture() },
        { path: ROUGHNESS_PATH, texture: makeTexture() },
        { path: METALLIC_PATH, texture: makeTexture() },
        { path: EMISSION_PATH, texture: makeTexture() },
      ],
    });
    const slots = [
      'texture_albedo',
      'texture_normal',
      'texture_roughness',
      'texture_metallic',
      'texture_emission',
    ];
    expect(slots.map((slot) => boundTo(renderer, slot).length)).toEqual([1, 1, 1, 1, 1]);
  });

  // With no `material_override`, `surface_material_override/0` reaches `texture_albedo` through its material.
  it('binds the albedo_texture of surface_material_override/0', async () => {
    const fake = createFakeResourceLoader();
    fake.textures.seed(TEXTURE_PATH, makeTexture());

    const surfaceMap = new Map<number, string>([[0, 'SubResource("Mat")']]);
    const node: TscnNode = {
      rawProperties: {},
      name: 'SurfacePlane',
      type: 'MeshInstance3D',
      children: [],
      properties: {
        ...GEOMETRY_INSTANCE_DEFAULTS,
        name: 'SurfacePlane',
        mesh: 'SubResource("Plane_1")',
        // No `materialOverride`: only the surface slot.
        surfaceMaterialOverrides: surfaceMap,
      } as MeshInstance3DProperties,
    };

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[
            subResource('PlaneMesh', 'Plane_1', { size: 'Vector2(2, 2)' }),
            subResource('StandardMaterial3D', 'Mat', {
              albedo_texture: 'ExtResource("1_tex")',
            }),
          ]}
          externalResources={[extRef('1_tex', TEXTURE_PATH)]}
        >
          <MeshInstance3D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    await settleLoads();

    expect(boundTo(renderer, 'texture_albedo')).toHaveLength(1);
  });

  // Production loads every texture asynchronously, so the empty cache, then the
  // `loaded` emit, then the re-render is the real path, which a seeded cache skips.
  it('draws nothing until an async texture arrives, then draws it', async () => {
    const fake = createFakeResourceLoader();
    // Nothing seeded: the texture arrives through the bus after the first render.

    const surfaceMap = new Map<number, string>([[0, 'SubResource("Mat")']]);
    const node: TscnNode = {
      rawProperties: {},
      name: 'AsyncPlane',
      type: 'MeshInstance3D',
      children: [],
      properties: {
        ...GEOMETRY_INSTANCE_DEFAULTS,
        name: 'AsyncPlane',
        mesh: 'SubResource("Plane_1")',
        surfaceMaterialOverrides: surfaceMap,
      } as MeshInstance3DProperties,
    };

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[
            subResource('PlaneMesh', 'Plane_1', { size: 'Vector2(2, 2)' }),
            subResource('StandardMaterial3D', 'Mat', {
              albedo_texture: 'ExtResource("1_tex")',
            }),
          ]}
          externalResources={[extRef('1_tex', TEXTURE_PATH)]}
        >
          <MeshInstance3D node={node} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    await settleLoads();
    expect(drawnMaterial(renderer).visible).toBe(false);

    // The file pipeline emits `loaded` once createTextureFromBuffer has decoded the file.
    await ReactThreeTestRenderer.act(async () => {
      fake.eventBus.emit<THREE.Texture>('texture', 'loaded', TEXTURE_PATH, makeTexture());
    });
    await settleLoads();

    expect(drawnMaterial(renderer).visible).toBe(true);
    expect(boundTo(renderer, 'texture_albedo')).toHaveLength(1);
  });
});
