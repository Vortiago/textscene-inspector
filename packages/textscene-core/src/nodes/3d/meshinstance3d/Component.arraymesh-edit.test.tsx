/**
 * A mounted MeshInstance3D whose scene ArrayMesh the user edits in the source pane:
 * every keystroke re-parses the scene, and the preview must follow each edit.
 */
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoader } from '../../../index';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { albedoHex } from '../testing/surfaceUniforms';
import { wallQuadSurfaces } from '../../../resources/testing/arrayMeshSurfaces';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { createHotReloadHarness } from '../../../resources/testing/hotReloadHarness';

const MeshInstance3D = registeredComponent('MeshInstance3D');

const MESH_ID = 'ArrayMesh_inline';

const NODE: TscnNode = {
  rawProperties: {},
  name: 'Wall',
  type: 'MeshInstance3D',
  children: [],
  properties: {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: 'Wall',
    mesh: `SubResource("${MESH_ID}")`,
    surfaceMaterialOverrides: new Map(),
  } as MeshInstance3DProperties,
};

function scene(loader: ResourceLoader, internalResources: TscnInternalResource[]) {
  return (
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider internalResources={internalResources} externalResources={[]}>
        <MeshInstance3D node={NODE} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

function inlineMesh(surfaces: string): TscnInternalResource {
  return { id: MESH_ID, type: 'ArrayMesh', data: { _surfaces: surfaces } };
}

function albedoMaterial(id: string, albedo: string): TscnInternalResource {
  return { id, type: 'StandardMaterial3D', data: { albedo_color: albedo } };
}

describe('<MeshInstance3D> scene ArrayMesh edited while mounted', () => {
  it("follows an edit to a surface material's body that leaves the surface bytes alone", async () => {
    const loader = loaderServing();
    const surfaces = wallQuadSurfaces({ material: 'SubResource("Mat")', name: 'wall' });
    const renderer = await ReactThreeTestRenderer.create(
      scene(loader, [inlineMesh(surfaces), albedoMaterial('Mat', 'Color(1, 0, 0, 1)')])
    );
    await settleLoads();

    await renderer.update(scene(loader, [inlineMesh(surfaces), albedoMaterial('Mat', 'Color(0, 0, 1, 1)')]));
    await settleLoads();

    expect(albedoHex(findMesh(renderer.scene).material as THREE.Material)).toBe('0000ff');
  });

  it('binds every surface material when a one-surface mesh gains a second surface', async () => {
    const loader = loaderServing();
    const red = albedoMaterial('Red', 'Color(1, 0, 0, 1)');
    const blue = albedoMaterial('Blue', 'Color(0, 0, 1, 1)');
    const oneSurface = wallQuadSurfaces({ material: 'SubResource("Red")', name: 'a' });
    const twoSurfaces = wallQuadSurfaces(
      { material: 'SubResource("Red")', name: 'a' },
      { material: 'SubResource("Blue")', name: 'b' }
    );
    const renderer = await ReactThreeTestRenderer.create(scene(loader, [inlineMesh(oneSurface), red, blue]));
    await settleLoads();

    await renderer.update(scene(loader, [inlineMesh(twoSurfaces), red, blue]));
    await settleLoads();

    const materials = findMesh(renderer.scene).material as THREE.Material[];
    expect(materials.map(albedoHex)).toEqual(['ff0000', '0000ff']);
  });

  it('draws the material a surface gains in an edit', async () => {
    const loader = loaderServing();
    const blue = albedoMaterial('Blue', 'Color(0, 0, 1, 1)');
    const bare = wallQuadSurfaces({ name: 'wall' });
    const renderer = await ReactThreeTestRenderer.create(scene(loader, [inlineMesh(bare), blue]));
    await settleLoads();

    const dressed = wallQuadSurfaces({ material: 'SubResource("Blue")', name: 'wall' });
    await renderer.update(scene(loader, [inlineMesh(dressed), blue]));
    await settleLoads();

    expect(albedoHex(findMesh(renderer.scene).material as THREE.Material)).toBe('0000ff');
  });
});

describe('<MeshInstance3D> ArrayMesh file edited on disk while mounted', () => {
  const MESH_PATH = 'res://quad.tres';
  const meshFile = (surfaces: string, resources = '') =>
    `[gd_resource type="ArrayMesh" format=4]\n\n${resources}[resource]\n_surfaces = ${surfaces}\n`;
  const fileNode: TscnNode = { ...NODE, properties: { ...NODE.properties, mesh: 'ExtResource("1")' } };

  function fileScene(loader: ResourceLoader) {
    return (
      <ResourceLoaderProvider loader={loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: '1', path: MESH_PATH, type: 'ArrayMesh' }]}
        >
          <MeshInstance3D node={fileNode} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
  }

  it('draws the material a surface of the file gains in an edit', async () => {
    const { provider, loader } = createHotReloadHarness();
    provider.write(MESH_PATH, meshFile(wallQuadSurfaces({ name: 'wall' })));
    const renderer = await ReactThreeTestRenderer.create(fileScene(loader));
    await settleLoads();

    const blue = '[sub_resource type="StandardMaterial3D" id="Blue"]\nalbedo_color = Color(0, 0, 1, 1)\n\n';
    const dressed = wallQuadSurfaces({ material: 'SubResource("Blue")', name: 'wall' });
    provider.write(MESH_PATH, meshFile(dressed, blue));
    await ReactThreeTestRenderer.act(async () => loader.provideFile(MESH_PATH));
    await settleLoads();

    await vi.waitFor(() =>
      expect(albedoHex(findMesh(renderer.scene).material as THREE.Material)).toBe('0000ff')
    );
  });
});
