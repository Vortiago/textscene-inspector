import { act } from 'react';
import { parseTresFile } from '../../../parser/parsedResource';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as spatialSurface from '../../spatialShader/spatialSurface';
import { subResource } from '../../../testing/subResource';
import type { TscnInternalResource, TscnNode, TscnScene } from '../../../parser/types';
import { NodeDispatcher } from '../../NodeDispatcher';
import { SceneStack } from '../../testing/SceneStack';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { GLB_SCENE_ROOT_TYPE } from '../../../resources/glbSceneRoot';
import { INSTANTIABLE_SCENE } from '../../../parser/sceneDefaults.testkit';
import { tagImportedMaterial } from '../../../resources/formats/glb/importedMaterials';
import { gltfImportedMaterial } from '../../../godot/import/gltfMaterials';
import { tagImportMaterial } from '../../../resources/formats/glb/glbProcessing';
import '../../nodes/index';

vi.mock('../../spatialShader/spatialSurface', () => ({
  surfaceShaderOf: vi.fn(() => ({ code: '', file: '', textures: {}, parametersWith: () => ({}) })),
  spatialSurfaceOf: () => ({ refusal: { message: 'stub' } }),
  disposeSpatial: () => {},
  drawnMaterialsOf: () => [],
  setParameterValues: () => {},
  withGodotSurface: () => {},
}));
vi.mock('../../../shaders/nodesHandler.js', () => ({ installNodesHandler: () => {} }));

const GLB_PATH = 'res://assets/town.glb';
const REMAP_PATH = 'res://materials/road.tres';
const INTERNALS = [
  subResource('StandardMaterial3D', 'Mat_red', { albedo_color: 'Color(1, 0, 0, 1)' }),
] as TscnInternalResource[];
const REMAP_TRES = '[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nroughness = 0.25\n';
const GLTF_ROAD = { pbrMetallicRoughness: { baseColorFactor: [0, 0, 1, 1], metallicFactor: 0 } };

const GLB_SCENE: TscnScene = {
  ...INSTANTIABLE_SCENE,
  nodes: [
    {
      rawProperties: {},
      name: 'town',
      type: GLB_SCENE_ROOT_TYPE,
      children: [],
      properties: { glbPath: GLB_PATH } as Record<string, unknown>,
    },
  ],
  externalResources: [],
  internalResources: [],
};

function glbWithRoad(remap?: string): THREE.Object3D {
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial();
  const road = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  road.name = 'road';
  root.add(road);
  if (remap) tagImportMaterial(material, remap);
  return root;
}

function townWithRoad(rawProperties: Record<string, string>): TscnNode {
  return {
    rawProperties: {},
    name: 'town',
    type: 'Node3D',
    instance: 'ExtResource("glb_1")',
    children: [
      {
        name: 'road',
        type: 'Node',
        children: [],
        overridesExistingNode: true,
        rawProperties,
        properties: { name: 'road' } as Record<string, unknown>,
      },
    ],
    properties: { name: 'town' } as Record<string, unknown>,
  };
}

const surfaceShaderOf = vi.mocked(spatialSurface.surfaceShaderOf);

/** The properties of each BaseMaterial3D the road's surface drew through the translator. */
async function drawnProperties(rawProperties: Record<string, string>, remap?: string) {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(GLB_PATH, GLB_SCENE);
  const glb = glbWithRoad(remap);
  fake.glbMeshes.seed(GLB_PATH, glb);
  // After the seed, whose tags import every material as Godot's default.
  glb.traverse((object) => {
    if (object instanceof THREE.Mesh)
      tagImportedMaterial(object.material, gltfImportedMaterial(GLTF_ROAD, {}, false));
  });
  if (remap) fake.resources.seed(REMAP_PATH, parseTresFile(REMAP_TRES));
  await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: INTERNALS,
        externalResources: [{ id: 'glb_1', path: GLB_PATH, type: 'PackedScene' }],
      }}
    >
      <NodeDispatcher nodes={[townWithRoad(rawProperties)]} />
    </SceneStack>
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return surfaceShaderOf.mock.calls.map(([source]) =>
    'baseMaterial' in source ? source.baseMaterial.properties : null
  );
}

describe('the material a GLB surface draws', () => {
  afterEach(() => surfaceShaderOf.mockClear());

  it('draws the glTF material as Godot imports it', async () => {
    expect(await drawnProperties({})).toContainEqual(
      expect.objectContaining({ albedo_color: 'Color(0, 0, 1, 1)' })
    );
  });

  it('draws material_override in place of the glTF material', async () => {
    const drawn = await drawnProperties({ material_override: 'SubResource("Mat_red")' });

    expect(drawn).toContainEqual({ albedo_color: 'Color(1, 0, 0, 1)' });
    expect(drawn).not.toContainEqual(expect.objectContaining({ albedo_color: 'Color(0, 0, 1, 1)' }));
  });

  it('draws surface_material_override/0 on surface 0', async () => {
    const drawn = await drawnProperties({ 'surface_material_override/0': 'SubResource("Mat_red")' });

    expect(drawn).toContainEqual({ albedo_color: 'Color(1, 0, 0, 1)' });
  });

  it('draws the import remap in place of the glTF material', async () => {
    const drawn = await drawnProperties({}, REMAP_PATH);

    expect(drawn).toContainEqual({ roughness: '0.25' });
    expect(drawn).not.toContainEqual(expect.objectContaining({ albedo_color: 'Color(0, 0, 1, 1)' }));
  });
});
