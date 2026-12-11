/**
 * Each property of an instanced sub-scene resolves both kinds of id against the scene that
 * wrote it: a grafted node's and an override's in the host, the sub-scene's own in the
 * sub-scene. Ids are per file, and a hand-written scene numbers from 1, so they
 * collide readily. Only a collision tells the scopes apart: the provider inherits the
 * ambient pool, and the wrong `1` still parses and draws.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode, TscnScene } from '../parser/types';
import { NodeDispatcher } from './NodeDispatcher';
import { TscnParser } from '../parser/TscnParser';
import { SceneStack } from './testing/SceneStack';
import { settleLoads } from './testing/settleLoads';
import type { SurfaceShaderSource } from './spatialShader/surfaceShader';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader';

import './nodes/index';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../nodes/3d/geometryinstance3d/types';
import { INSTANTIABLE_SCENE } from '../parser/sceneDefaults.testkit';

vi.mock('./spatialShader/spatialSurface', () => ({
  surfaceShaderOf: (source: unknown) => ({
    code: '',
    file: '',
    source,
    textures: {},
    parametersWith: () => ({}),
  }),
  spatialSurfaceOf: (_gl: unknown, shader: { source: unknown }) => {
    const material = new THREE.MeshBasicMaterial();
    material.userData.source = shader.source;
    return { spatial: { material, parameters: new Map(), pointDraw: null }, samplers: {} };
  },
  disposeSpatial: () => {},
  drawnMaterialsOf: ({ material }: { material: unknown }) => [material],
  setParameterValues: () => {},
  boundSamplerTextures: () => [],
  nodeInstanceUniformsOf: () => ({ addMaterial: () => () => {} }),
  withGodotSurface: () => {},
}));

vi.mock('../shaders/nodesHandler.js', () => ({ installNodesHandler: () => {} }));

const SUB_SCENE = 'res://sub.tscn';
const RED = 'Color(1, 0, 0, 1)';
const BLUE = 'Color(0, 0, 1, 1)';

/** The albedo of the material the mesh named `name` is translated from. */
function albedoOf(renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>, name: string) {
  const mesh = renderer.scene
    .findAllByType('Mesh')
    .map((m) => m.instance as THREE.Mesh)
    .find((m) => m.name === name);
  expect(mesh, `${name} should render`).toBeDefined();
  const material = Array.isArray(mesh!.material) ? mesh!.material[0] : mesh!.material;
  const source = material!.userData.source as SurfaceShaderSource;
  return 'baseMaterial' in source ? source.baseMaterial.properties.albedo_color : undefined;
}

/** The instanced scene: one root, and a `1` of its own that must NOT win. */
function subScene(): TscnScene {
  return {
    ...INSTANTIABLE_SCENE,
    nodes: [
      {
        rawProperties: {},
        name: 'SubRoot',
        type: 'Node3D',
        children: [
          { rawProperties: {}, name: 'Anchor', type: 'Node3D', children: [], properties: { name: 'Anchor' } },
        ],
        properties: { name: 'SubRoot' },
      },
    ],
    externalResources: [],
    internalResources: [
      // Same id, different resource: blue.
      { id: '1', type: 'StandardMaterial3D', data: { albedo_color: 'Color(0, 0, 1, 1)' } },
    ],
  };
}

/** The host's deep child, parented INSIDE the instance at `Anchor`. */
function hostGraftedMesh(): TscnNode {
  return {
    rawProperties: {},
    name: 'Painted',
    type: 'MeshInstance3D',
    children: [],
    instanceSubPath: 'Anchor',
    properties: {
      ...GEOMETRY_INSTANCE_DEFAULTS,
      name: 'Painted',
      mesh: 'SubResource("Box")',
      // Authored in the HOST, so this `1` is the host's RED one.
      materialOverride: 'SubResource("1")',
      surfaceMaterialOverrides: new Map(),
    },
  };
}

async function render() {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(SUB_SCENE, subScene());

  const instancing: TscnNode = {
    rawProperties: {},
    name: 'Instanced',
    type: 'Node3D',
    instance: 'ExtResource("sub")',
    children: [hostGraftedMesh()],
    properties: { name: 'Instanced' },
  };

  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: [
          { id: 'Box', type: 'BoxMesh', data: { size: 'Vector3(1, 1, 1)' } },
          { id: '1', type: 'StandardMaterial3D', data: { albedo_color: 'Color(1, 0, 0, 1)' } },
        ],
        externalResources: [{ id: 'sub', path: SUB_SCENE, type: 'PackedScene' }],
      }}
    >
      <NodeDispatcher nodes={[instancing]} />
    </SceneStack>
  );
  await settleLoads();
  return renderer;
}

describe('a grafted node resolves SubResource ids against its authoring scene', () => {
  it('takes the HOST material when both scenes declare the same id', async () => {
    const renderer = await render();

    expect(albedoOf(renderer, 'Painted')).toBe(RED);
  });
});

/** The instanced scene as a file: `Painted` draws the sub-scene's BLUE `1`, and so does its child `Inner`. */
const SUB_SCENE_TEXT = `[gd_scene format=3]

[sub_resource type="BoxMesh" id="Box"]

[sub_resource type="StandardMaterial3D" id="1"]
albedo_color = Color(0, 0, 1, 1)

[node name="SubRoot" type="MeshInstance3D"]
mesh = SubResource("Box")
material_override = SubResource("1")

[node name="Anchor" type="Node3D" parent="."]

[node name="Painted" type="MeshInstance3D" parent="Anchor"]
mesh = SubResource("Box")
material_override = SubResource("1")

[node name="Inner" type="MeshInstance3D" parent="Anchor/Painted"]
mesh = SubResource("Box")
material_override = SubResource("1")
`;

/** The host as a file, `overrides` appended: its own `1` is RED. */
function hostText(overrides: string): string {
  return `[gd_scene format=3]

[ext_resource type="PackedScene" path="${SUB_SCENE}" id="sub"]

[sub_resource type="StandardMaterial3D" id="1"]
albedo_color = Color(1, 0, 0, 1)

[node name="Instanced" instance=ExtResource("sub")]
${overrides}`;
}

async function renderOverride(overrides: string) {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(SUB_SCENE, new TscnParser().parse(SUB_SCENE_TEXT));
  const host = new TscnParser().parse(hostText(overrides));

  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack loader={fake.loader} scene={host}>
      <NodeDispatcher nodes={host.nodes} />
    </SceneStack>
  );
  await settleLoads();
  return renderer;
}

describe('an override resolves only the properties it authored in the host', () => {
  it('keeps the sub-scene material of a node whose override sets something else', async () => {
    const renderer = await renderOverride('\n[node name="Painted" parent="Anchor"]\nvisible = true\n');

    expect(albedoOf(renderer, 'Painted')).toBe(BLUE);
  });

  it('takes the host material an override sets', async () => {
    const renderer = await renderOverride(
      '\n[node name="Painted" parent="Anchor"]\nmaterial_override = SubResource("1")\n'
    );

    expect(albedoOf(renderer, 'Painted')).toBe(RED);
  });

  it('keeps the sub-scene material below an overridden node', async () => {
    const renderer = await renderOverride(
      '\n[node name="Painted" parent="Anchor"]\nmaterial_override = SubResource("1")\n'
    );

    expect(albedoOf(renderer, 'Inner')).toBe(BLUE);
  });

  it('takes the host material the instance node itself sets on the sub-scene root', async () => {
    const renderer = await renderOverride('material_override = SubResource("1")\n');

    expect(albedoOf(renderer, 'Instanced')).toBe(RED);
  });
});
