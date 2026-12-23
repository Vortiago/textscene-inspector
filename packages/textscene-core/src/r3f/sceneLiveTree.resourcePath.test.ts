import { describe, expect, it, vi } from 'vitest';
import './sceneLiveTree.js';
import { VARIANT_TYPE } from '../godot/variant/variantType';
import { openScene, type Scene } from '../scene/openScene';
import { valueOfSceneValue } from '../scene/variant';

const LEAF = `[gd_scene format=3]

[sub_resource type="BoxMesh" id="1"]

[node name="Leaf" type="MeshInstance3D"]
mesh = SubResource("1")
`;

const MIDDLE = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://leaf.tscn" id="9"]

[sub_resource type="CapsuleMesh" id="1"]

[node name="Middle" type="Node3D"]

[node name="Leaf" parent="." instance=ExtResource("9")]
mesh = SubResource("1")

[node name="Plain" parent="." instance=ExtResource("9")]
`;

const HOST = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://middle.tscn" id="9"]

[sub_resource type="SphereMesh" id="1"]

[sub_resource type="StandardMaterial3D" id="red"]

[node name="Host" type="Node3D"]

[node name="M" parent="." instance=ExtResource("9")]

[node name="Leaf" parent="M"]
mesh = SubResource("1")
material_override = SubResource("red")

[node name="Untouched" parent="." instance=ExtResource("9")]

[editable path="M"]
`;

const FILES: Readonly<Record<string, string>> = { 'res://leaf.tscn': LEAF, 'res://middle.tscn': MIDDLE };
const provider = { loadResource: async (path: string) => FILES[path] ?? null };

async function resourcePathAt(scene: Scene, path: string, property: string): Promise<string | undefined> {
  await vi.waitFor(() => expect(scene.getNodeOrNull(path)).not.toBeNull());
  const value = valueOfSceneValue((await scene.getNode(path).get(property))!);
  return value.type === VARIANT_TYPE.OBJECT ? value.resource?.path : undefined;
}

// Each path is the `resource_path` that Godot 4.6.3 prints for the node (measured).
describe('the path of a resource a node of an instance holds', () => {
  const openHost = () => openScene({ source: HOST, provider, rootScenePath: 'res://host.tscn' });

  it("names the host's file for an override whose id the instanced file holds too", async () => {
    expect(await resourcePathAt(openHost(), 'M/Leaf', 'mesh')).toBe('res://host.tscn::1');
  });

  it("names the host's file for an override whose id the instanced file lacks", async () => {
    expect(await resourcePathAt(openHost(), 'M/Leaf', 'material_override')).toBe('res://host.tscn::red');
  });

  it('names the file between them for the override that file wrote', async () => {
    expect(await resourcePathAt(openHost(), 'Untouched/Leaf', 'mesh')).toBe('res://middle.tscn::1');
  });

  it('names the instanced file for a node no override reaches', async () => {
    expect(await resourcePathAt(openHost(), 'M/Plain', 'mesh')).toBe('res://leaf.tscn::1');
  });

  it("names the host's file where the host gave the scene no path", async () => {
    const scene = openScene({ source: HOST, provider });
    expect(await resourcePathAt(scene, 'M/Leaf', 'mesh')).toBe(`${scene.rootScenePath}::1`);
  });

  it('answers no resource for an id that only the instanced file declares', async () => {
    const source = HOST.replace('[sub_resource type="SphereMesh" id="1"]\n', '');
    expect(await resourcePathAt(openScene({ source, provider }), 'M/Leaf', 'mesh')).toBeUndefined();
  });

  it('answers the last file a repeated external id names', async () => {
    const source = `[gd_scene format=3]

[ext_resource type="Material" path="res://a.tres" id="1"]
[ext_resource type="Material" path="res://b.tres" id="1"]

[node name="Root" type="MeshInstance3D"]
material_override = ExtResource("1")
`;
    expect(await resourcePathAt(openScene({ source, provider }), '.', 'material_override')).toBe(
      'res://b.tres'
    );
  });
});

it('writes an override back that it read, as a resource of the root scene', async () => {
  const scene = openScene({ source: HOST, provider, rootScenePath: 'res://host.tscn' });
  await vi.waitFor(() => expect(scene.getNodeOrNull('M/Leaf')).not.toBeNull());
  const leaf = scene.getNode('M/Leaf');
  await leaf.set('material_overlay', (await leaf.get('material_override'))!);

  expect(await resourcePathAt(scene, 'M/Leaf', 'material_overlay')).toBe('res://host.tscn::red');
});
