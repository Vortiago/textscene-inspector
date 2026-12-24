import { describe, expect, it, vi } from 'vitest';
import '../../r3f/sceneLiveTree.js';
import { nodesGlb } from '../../resources/formats/glb/testing/nodesGlb';
import { VARIANT_TYPE as T } from '../../godot/variant/variantType';
import { openScene, type Scene } from '../openScene';
import { variant } from '../variant';
import { meshSurfaceOverrides } from './meshSurfaceOverrides';

const SURFACE = `{
"aabb": AABB(0, 0, 0, 1, 1, 0),
"format": 34359742465,
"primitive": 3,
"vertex_count": 3,
"vertex_data": PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 63, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 63, 0, 0, 128, 63, 0, 0, 0, 0)
}`;

/** The mesh `box` and Body of the glTF have one surface. The mesh `two` and Pair of the glTF have two. */
const sceneText = (nodes: string) => `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://model.glb" id="model"]

[sub_resource type="BoxMesh" id="box"]

[sub_resource type="ArrayMesh" id="two"]
_surfaces = [${SURFACE}, ${SURFACE}]

[sub_resource type="StandardMaterial3D" id="mat"]

[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("model")]

${nodes}`;

const own = (lines: string) => `[node name="Own" type="MeshInstance3D" parent="."]\n${lines}\n`;
const imported = (name: string, lines: string) => `[node name="${name}" parent="Model"]\n${lines}\n`;
const material = (surface: number) => `surface_material_override/${surface} = SubResource("mat")`;

async function sceneOf(nodes: string): Promise<Scene> {
  const model = nodesGlb([
    { name: 'Body', mesh: 0 },
    { name: 'Pair', mesh: 1 },
  ]);
  const scene = openScene({
    source: sceneText(nodes),
    rootScenePath: 'res://main.tscn',
    provider: { loadResource: async (path) => (path === 'res://model.glb' ? model : null) },
  });
  await vi.waitFor(() => expect(scene.getNode('Model').getChildren()).toHaveLength(2));
  return scene;
}

const setMesh = async (scene: Scene, path: string, id: 'box' | 'two') =>
  scene.getNode(path).set('mesh', await scene.load(`res://main.tscn::${id}`));

const MATERIAL = 'Resource("res://main.tscn::mat")';

/** Each override 0 to 2 as `var_to_str` writes it: `null` text for an unset one, null for no such surface. */
const overridesAt = (scene: Scene, path: string) =>
  Promise.all(
    [0, 1, 2].map(async (surface) => {
      const value = await scene.getNode(path).get(`surface_material_override/${surface}`);
      return value === null ? null : (value as { text: string }).text;
    })
  );

// Each answer is what Godot 4.6.3 gives for the same scene and the same writes (measured).
describe('surface_material_override after a write of the mesh', () => {
  it('drops the surfaces of an imported mesh that a mesh with fewer replaces', async () => {
    const scene = await sceneOf(imported('Pair', `${material(0)}\n${material(1)}`));
    await setMesh(scene, 'Model/Pair', 'box');
    expect(await overridesAt(scene, 'Model/Pair')).toEqual([MATERIAL, null, null]);
  });

  it('adds the surfaces of a mesh with more than the imported mesh', async () => {
    const scene = await sceneOf('');
    await setMesh(scene, 'Model/Body', 'two');
    expect(await overridesAt(scene, 'Model/Body')).toEqual(['null', 'null', null]);
  });

  it('keeps the surfaces of an imported mesh that a null mesh replaces', async () => {
    const scene = await sceneOf(imported('Pair', material(1)));
    await scene.getNode('Model/Pair').set('mesh', variant('null'));
    expect(await overridesAt(scene, 'Model/Pair')).toEqual(['null', MATERIAL, null]);
  });

  it('keeps the surfaces of a mesh of the file that a null mesh replaces', async () => {
    const scene = await sceneOf(own(`mesh = SubResource("box")\n${material(0)}`));
    await scene.getNode('Own').set('mesh', variant('null'));
    expect(await overridesAt(scene, 'Own')).toEqual([MATERIAL, null, null]);
  });

  it('gives back no material that the mesh of the file had no surface for', async () => {
    const scene = await sceneOf(own(`mesh = SubResource("box")\n${material(1)}`));
    await setMesh(scene, 'Own', 'two');
    expect(await overridesAt(scene, 'Own')).toEqual(['null', 'null', null]);
  });
});

// Each answer is what Godot 4.6.3 gives for the same writes in the same order (measured).
describe('surface_material_override after two writes of the mesh', () => {
  const pairWithMaterials = () => sceneOf(imported('Pair', `${material(0)}\n${material(1)}`));

  it('gives back no material that a mesh with fewer surfaces dropped', async () => {
    const scene = await pairWithMaterials();
    await setMesh(scene, 'Model/Pair', 'box');
    await setMesh(scene, 'Model/Pair', 'two');
    expect(await overridesAt(scene, 'Model/Pair')).toEqual([MATERIAL, 'null', null]);
  });

  it('keeps the surfaces of the first mesh that a null mesh replaces', async () => {
    const scene = await pairWithMaterials();
    await setMesh(scene, 'Model/Pair', 'box');
    await scene.getNode('Model/Pair').set('mesh', variant('null'));
    expect(await overridesAt(scene, 'Model/Pair')).toEqual([MATERIAL, null, null]);
  });

  it('counts the surfaces of a mesh that a write sets a second time', async () => {
    const scene = await pairWithMaterials();
    await setMesh(scene, 'Model/Pair', 'two');
    await setMesh(scene, 'Model/Pair', 'box');
    await setMesh(scene, 'Model/Pair', 'two');
    expect(await overridesAt(scene, 'Model/Pair')).toEqual([MATERIAL, 'null', null]);
  });

  it('forgets the meshes of the writes once the scene has a new text', async () => {
    const scene = await pairWithMaterials();
    await setMesh(scene, 'Model/Pair', 'box');
    scene.setSource(sceneText(imported('Pair', material(1))));
    await vi.waitFor(() => expect(scene.getNode('Model').getChildren()).toHaveLength(2));
    expect(await overridesAt(scene, 'Model/Pair')).toEqual(['null', MATERIAL, null]);
  });
});

// Each answer is what Godot 4.6.3 gives for the same file (measured).
describe('surface_material_override in the order of the file', () => {
  it('drops a material that stands above the mesh, whose surface does not exist yet', async () => {
    const scene = await sceneOf(own(`${material(0)}\nmesh = SubResource("box")`));
    expect(await overridesAt(scene, 'Own')).toEqual(['null', null, null]);
  });

  it('drops a material of an imported mesh past the surfaces of the mesh a heading sets', async () => {
    const scene = await sceneOf(
      imported('Pair', `mesh = SubResource("box")\n${material(0)}\n${material(1)}`)
    );
    expect(await overridesAt(scene, 'Model/Pair')).toEqual([MATERIAL, null, null]);
  });
});

// Each answer is what Godot 4.6.3 gives for the same heading on an imported mesh of two surfaces (measured).
describe('meshSurfaceOverrides of a heading on an imported mesh', () => {
  const RED = { type: T.STRING, value: 'red' } as const;
  const HELD = { kind: 'value', value: RED };
  const UNSET = { kind: 'value', value: { type: T.OBJECT } };
  const REFUSED = { kind: 'refused' };
  const BOX = { type: 'BoxMesh', properties: {}, resourceOf: () => null };

  /** The override of surface 1, with each file text in the order of `properties` and `box` as each mesh. */
  const overrideOf = (properties: readonly string[], mesh: string | null) =>
    meshSurfaceOverrides('surface_material_override/1', {
      texts: Object.fromEntries(properties.map((property) => [property, ''])),
      stored: () => RED,
      fileValue: (property) =>
        property === 'mesh' ? { type: T.OBJECT, ...(mesh && { resource: { path: mesh } }) } : RED,
      writtenMeshes: [],
      importedSurfaceCount: 2,
      resource: async (path) => (path === 'box' ? BOX : null),
    });

  it('keeps a material below a null mesh', async () => {
    expect(await overrideOf(['mesh', 'surface_material_override/1'], null)).toEqual(HELD);
  });

  it('keeps a material above a null mesh', async () => {
    expect(await overrideOf(['surface_material_override/1', 'mesh'], null)).toEqual(HELD);
  });

  it('drops a material above a mesh with fewer surfaces', async () => {
    expect(await overrideOf(['surface_material_override/1', 'mesh'], 'box')).toEqual(REFUSED);
  });

  it('answers a null material for a surface that no text sets', async () => {
    expect(await overrideOf([], null)).toEqual(UNSET);
  });
});
