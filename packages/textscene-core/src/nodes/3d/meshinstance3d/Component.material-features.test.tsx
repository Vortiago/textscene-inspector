import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoader } from '../../../index';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import type { TscnExternalResource, TscnInternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { drawnMeshes } from '../testing/reactThreeTestInstance';
import { samplerTextures, shaderTextOf, uniformLanes, uniformScalar } from '../testing/surfaceUniforms';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { preloadResource } from '../../../resources/testing/preloadResource';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { settleLoads } from '../../../r3f/testing/settleLoads';

const MeshInstance3D = registeredComponent('MeshInstance3D');

function makeNode(materialId: string, name = 'Mesh'): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'MeshInstance3D',
    children: [],
    properties: {
      ...GEOMETRY_INSTANCE_DEFAULTS,
      name,
      mesh: 'SubResource("box")',
      materialOverride: `SubResource("${materialId}")`,
      surfaceMaterialOverrides: new Map(),
    } as MeshInstance3DProperties,
  };
}

/** The materials the scene's meshes draw, in tree order. */
function drawnMaterials(
  renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>
): THREE.Material[] {
  return drawnMeshes(renderer.scene).map((mesh) => mesh.material as THREE.Material);
}

async function renderWith(
  node: TscnNode,
  internalResources: TscnInternalResource[],
  externalResources: TscnExternalResource[],
  loader: ResourceLoader
) {
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider internalResources={internalResources} externalResources={externalResources}>
        <MeshInstance3D node={node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return renderer;
}

const BOX: TscnInternalResource = { id: 'box', type: 'BoxMesh', data: {} };

/** The one material a mesh draws once `data` is the body of its StandardMaterial3D. */
async function materialOf(data: Record<string, string>): Promise<THREE.Material> {
  const renderer = await renderWith(
    makeNode('mat'),
    [BOX, { id: 'mat', type: 'StandardMaterial3D', data }],
    [],
    loaderServing()
  );
  return drawnMaterials(renderer)[0]!;
}

describe('<MeshInstance3D> material features', () => {
  it('writes uv1_scale into the generated shader, and binds the loaded albedo texture', async () => {
    const loader = loaderServing();
    const tex = new THREE.Texture();
    preloadResource(loader, 'texture', 'res://textures/checker.png', tex);
    const internalResources: TscnInternalResource[] = [
      BOX,
      {
        id: 'mat',
        type: 'StandardMaterial3D',
        data: { albedo_texture: 'ExtResource("1")', uv1_scale: 'Vector3(2, 2, 1)' },
      },
    ];
    const externalResources: TscnExternalResource[] = [
      { id: '1', path: 'res://textures/checker.png', type: 'Texture2D' },
    ];

    const renderer = await renderWith(makeNode('mat'), internalResources, externalResources, loader);

    const material = drawnMaterials(renderer)[0]!;
    expect(uniformLanes(material, 'uv1_scale')).toEqual([2, 2, 1]);
    expect(samplerTextures(material, 'texture_albedo')).toHaveLength(1);
  });

  it('binds the loaded normal texture undecoded', async () => {
    const loader = loaderServing();
    const albedo = new THREE.Texture();
    const normal = new THREE.Texture();
    // As the loader hands them out: every decoded image is tagged sRGB before
    // any slot is known, which is exactly what the normal slot must undo.
    albedo.colorSpace = THREE.SRGBColorSpace;
    normal.colorSpace = THREE.SRGBColorSpace;
    preloadResource(loader, 'texture', 'res://textures/albedo.png', albedo);
    preloadResource(loader, 'texture', 'res://textures/normal.png', normal);
    const internalResources: TscnInternalResource[] = [
      BOX,
      {
        id: 'mat',
        type: 'StandardMaterial3D',
        data: {
          albedo_texture: 'ExtResource("1")',
          // Godot emits the normal sampler only inside `if (features[…])`.
          normal_enabled: 'true',
          normal_texture: 'ExtResource("2")',
        },
      },
    ];
    const externalResources: TscnExternalResource[] = [
      { id: '1', path: 'res://textures/albedo.png', type: 'Texture2D' },
      { id: '2', path: 'res://textures/normal.png', type: 'Texture2D' },
    ];

    const renderer = await renderWith(makeNode('mat'), internalResources, externalResources, loader);

    // `material.cpp:1092`: `texture_normal` has no `source_color`, so the sampler reads it undecoded.
    const [bound] = samplerTextures(drawnMaterials(renderer)[0]!, 'texture_normal');
    expect(bound!.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('writes no emission when emission_enabled is false', async () => {
    // emission_enabled is not set, which defaults to false, so a colour set does not draw.
    const material = await materialOf({
      emission: 'Color(1, 0, 0, 1)',
      emission_energy_multiplier: '5',
    });

    expect(shaderTextOf(material)).not.toContain('EMISSION');
  });

  it('respects emission color + energy when emission_enabled is true', async () => {
    const material = await materialOf({
      emission_enabled: 'true',
      emission: 'Color(1, 0, 0, 1)',
      emission_energy_multiplier: '5',
    });

    expect(uniformLanes(material, 'emission').slice(0, 3)).toEqual([1, 0, 0]);
    expect(uniformScalar(material, 'emission_energy')).toBe(5);
  });

  it('gives each consumer of a shared texture its own uv1_scale', async () => {
    const loader = loaderServing();
    const tex = new THREE.Texture();
    preloadResource(loader, 'texture', 'res://textures/shared.png', tex);
    const externalResources: TscnExternalResource[] = [
      { id: '1', path: 'res://textures/shared.png', type: 'Texture2D' },
    ];
    const internalResources: TscnInternalResource[] = [
      BOX,
      {
        id: 'matA',
        type: 'StandardMaterial3D',
        data: { albedo_texture: 'ExtResource("1")', uv1_scale: 'Vector3(0.5, 0.5, 1)' },
      },
      {
        id: 'matB',
        type: 'StandardMaterial3D',
        data: { albedo_texture: 'ExtResource("1")', uv1_scale: 'Vector3(2, 2, 1)' },
      },
    ];

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={loader}>
        <SceneResourcesProvider internalResources={internalResources} externalResources={externalResources}>
          <MeshInstance3D node={makeNode('matA', 'MeshA')} />
          <MeshInstance3D node={makeNode('matB', 'MeshB')} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    await settleLoads();

    const materials = drawnMaterials(renderer);
    expect(materials.map((material) => uniformLanes(material, 'uv1_scale')[0])).toEqual([0.5, 2]);
    expect(materials.map((material) => samplerTextures(material, 'texture_albedo').length)).toEqual([1, 1]);
  });

  it('writes the coat scalars of a clearcoat material', async () => {
    const material = await materialOf({
      clearcoat_enabled: 'true',
      clearcoat: '0.7',
      clearcoat_roughness: '0.25',
    });

    expect(uniformScalar(material, 'clearcoat')).toBeCloseTo(0.7, 5);
    expect(uniformScalar(material, 'clearcoat_roughness')).toBeCloseTo(0.25, 5);
  });

  it('writes no coat for a material that leaves clearcoat off', async () => {
    expect(shaderTextOf(await materialOf({ roughness: '0.4' }))).not.toContain('CLEARCOAT');
  });

  it('writes the rim scalars of a rim material', async () => {
    const material = await materialOf({ rim_enabled: 'true', rim: '0.7', rim_tint: '0.25' });

    expect(uniformScalar(material, 'rim')).toBeCloseTo(0.7, 5);
    expect(uniformScalar(material, 'rim_tint')).toBeCloseTo(0.25, 5);
  });

  it('writes heightmap_scale for the parallax shift', async () => {
    const material = await materialOf({ heightmap_enabled: 'true', heightmap_scale: '3' });

    expect(uniformScalar(material, 'heightmap_scale')).toBe(3);
  });

  it('writes no height mapping for a material without a heightmap', async () => {
    expect(shaderTextOf(await materialOf({ roughness: '0.4' }))).not.toContain('heightmap');
  });
});
