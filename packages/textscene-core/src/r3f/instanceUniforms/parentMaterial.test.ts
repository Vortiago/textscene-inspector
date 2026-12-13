import { describe, expect, it, vi } from 'vitest';
import '../sceneLiveTree.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';

const PHASE = 'instance_shader_parameters/phase';
const NIL = variant('null');
const SOURCE = `[gd_scene format=3]

[sub_resource type="Shader" id="Tint"]
code = "shader_type canvas_item;
render_mode unshaded;
instance uniform float phase = 0.375;
instance uniform float original = 0.25;
void fragment(){
    COLOR = vec4(phase, 0.25, 0.125, 1.0);
}
"

[sub_resource type="ShaderMaterial" id="Warm"]
shader = SubResource("Tint")

[sub_resource type="Shader" id="Other"]
code = "shader_type canvas_item;
render_mode unshaded;
instance uniform float phase = 0.875;
instance uniform float other = 0.75;
void fragment(){
    COLOR = vec4(0.125, 0.25, phase, 1.0);
}
"

[sub_resource type="ShaderMaterial" id="Cold"]
shader = SubResource("Other")

[node name="Combined" type="Node2D"]
material = SubResource("Warm")
use_parent_material = true

[node name="Child" type="ColorRect" parent="."]
offset_left = 16.0
offset_top = 32.0
offset_right = 112.0
offset_bottom = 148.0
material = SubResource("Cold")
use_parent_material = true

[node name="Plain" type="Node" parent="."]

[node name="Alone" type="ColorRect" parent="Plain"]
offset_left = 144.0
offset_top = 32.0
offset_right = 240.0
offset_bottom = 148.0
material = SubResource("Cold")
use_parent_material = true

[node name="Top" type="ColorRect" parent="."]
top_level = true
offset_left = 272.0
offset_top = 32.0
offset_right = 368.0
offset_bottom = 148.0
material = SubResource("Cold")
use_parent_material = true

[node name="Empty" type="Node2D" parent="."]

[node name="Masked" type="ColorRect" parent="Empty"]
offset_left = 400.0
offset_top = 32.0
offset_right = 496.0
offset_bottom = 148.0
material = SubResource("Cold")
use_parent_material = true

[node name="Use" type="Node2D" parent="."]
use_parent_material = true

[node name="Grandchild" type="ColorRect" parent="Use"]
offset_left = 528.0
offset_top = 32.0
offset_right = 624.0
offset_bottom = 148.0
material = SubResource("Cold")
use_parent_material = true
`;

describe('a canvas material chain without a view', () => {
  it('does not open a packed branch cut off by a local override', async () => {
    const loadResource = vi.fn(async () => null);
    const source =
      SOURCE.replace(
        '[gd_scene format=3]',
        `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://unrelated.tscn" id="Other"]
`
      ) +
      `
[node name="Cut" parent="." instance=ExtResource("Other")]
use_parent_material = false

[node name="Lifted" parent="." instance=ExtResource("Other")]
top_level = true
`;
    const scene = openScene({ source, rootScenePath: 'res://main.tscn', provider: { loadResource } });
    try {
      await scene.getNode('.').set('material', NIL);
      expect(await scene.getNode('Child').get(PHASE)).toBe(0.375);
      expect(loadResource).not.toHaveBeenCalledWith('res://unrelated.tscn', 'PackedScene');
    } finally {
      scene.dispose();
    }
  });

  it('keeps the old declarations through a top-level move until the child itself rebinds', async () => {
    const scene = openScene({
      source: SOURCE,
      rootScenePath: 'res://main.tscn',
      provider: { loadResource: async () => null },
    });
    try {
      const child = scene.getNode('Child');
      const use = scene.getNode('Use');
      const nested = scene.getNode('Use/Grandchild');
      await child.set('top_level', true);
      await use.set('top_level', true);
      for (const item of [child, use, nested]) {
        await item.set(PHASE, NIL);
        expect(await item.get(PHASE)).toBe(0.375);
      }
      await scene.getNode('.').set('material', await scene.load('res://main.tscn::Cold'));
      for (const item of [child, use]) {
        await item.set('top_level', false);
        await item.set(PHASE, NIL);
        expect(await item.get(PHASE)).toBe(0.375);
        await item.set('use_parent_material', true);
        await item.set(PHASE, NIL);
        expect(await item.get(PHASE)).toBe(0.875);
      }
      expect(await nested.get(PHASE)).toBe(0.375);
    } finally {
      scene.dispose();
    }
  });

  it('keeps the declarations in a nested scene when the parent changes before the first child read', async () => {
    const path = 'res://child.tscn';
    const instance = `[gd_scene format=3]
[node name="Child" type="Node2D"]
use_parent_material = true

[node name="Leaf" type="Node2D" parent="."]
use_parent_material = true
`;
    const source =
      SOURCE.replace(
        '[gd_scene format=3]',
        `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://child.tscn" id="Nested"]
`
      ) +
      `
[node name="Instance" parent="." instance=ExtResource("Nested")]
`;
    const scene = openScene({
      source,
      rootScenePath: 'res://main.tscn',
      provider: { loadResource: async (p) => (p === path ? instance : null) },
    });
    try {
      await scene.getNode('.').set('material', await scene.load('res://main.tscn::Cold'));
      await vi.waitFor(() => expect(scene.getNodeOrNull('Instance/Leaf')?.type).toBe('Node2D'));
      const leaf = scene.getNode('Instance/Leaf');
      expect(await leaf.get(PHASE)).toBe(0.375);
      await leaf.set(PHASE, NIL);
      expect(await leaf.get(PHASE)).toBe(0.375);
    } finally {
      scene.dispose();
    }
  });
  it('keeps each inherited set of declarations until that item refreshes its own material', async () => {
    const scene = openScene({
      source: SOURCE,
      rootScenePath: 'res://main.tscn',
      provider: { loadResource: async () => null },
    });
    try {
      const root = scene.getNode('.');
      const child = scene.getNode('Child');
      const use = scene.getNode('Use');
      const nested = scene.getNode('Use/Grandchild');
      const empty = scene.getNode('Empty/Masked');
      const cold = await scene.load('res://main.tscn::Cold');
      const warm = await scene.load('res://main.tscn::Warm');
      await nested.set(PHASE, 0.5);
      await root.set('material', cold);
      const written = scene.written()!;
      const children = written.scenes.get(written.rootScene)!.nodes[0]!.children;
      expect(children.find((c) => c.name === 'Child')?.rawProperties[PHASE]).toBe('0.375');
      expect(children.find((c) => c.name === 'Top')?.rawProperties[PHASE]).toBeUndefined();
      expect(children.find((c) => c.name === 'Empty')?.rawProperties[PHASE]).toBeUndefined();
      expect(await child.get(PHASE)).toBe(0.375);
      expect(await child.call('get_instance_shader_parameter', 'phase')).toBe(0.375);
      expect(await child.call('get_instance_shader_parameter', 'other')).toEqual(NIL);
      expect(await root.call('get_instance_shader_parameter', 'other')).toBe(0.75);
      expect(await nested.get(PHASE)).toBe(0.5);
      for (const item of [root, child, nested]) await item.set(PHASE, NIL);
      expect(await root.get(PHASE)).toBe(0.875);
      expect(await child.get(PHASE)).toBe(0.375);
      expect(await nested.get(PHASE)).toBe(0.375);
      await child.set('use_parent_material', true);
      await use.set('material', warm);
      expect(await child.get(PHASE)).toBe(0.375);
      expect(await child.call('get_instance_shader_parameter', 'other')).toBe(0.75);
      expect(await nested.call('get_instance_shader_parameter', 'other')).toEqual(NIL);
      await child.call('set_instance_shader_parameter', 'phase', NIL);
      await use.set(PHASE, NIL);
      expect(await child.get(PHASE)).toBe(0.875);
      expect(await use.get(PHASE)).toBe(0.875);
      await use.set('use_parent_material', false);
      await child.set('use_parent_material', false);
      for (const item of [use, child, nested]) await item.set(PHASE, NIL);
      expect(await use.get(PHASE)).toBe(0.375);
      expect(await child.get(PHASE)).toBe(0.875);
      expect(await nested.get(PHASE)).toBe(0.375);
      await root.set('material', warm);
      await scene.getNode('Empty').set('material', cold);
      expect(await empty.get(PHASE)).toEqual(NIL);
      await child.set('use_parent_material', true);
      await empty.set('use_parent_material', true);
      expect(await empty.get(PHASE)).toBe(0.875);
      await child.set(PHASE, NIL);
      expect(await child.get(PHASE)).toBe(0.375);
      expect(await child.call('get_instance_shader_parameter', 'original')).toBe(0.25);
      scene.setSource(SOURCE.replace('phase = 0.375', 'phase = 0.125'));
      expect(await scene.getNode('Child').get(PHASE)).toBe(0.125);
    } finally {
      scene.dispose();
    }
  });

  it('preserves a child on the first write and stops at each inheritance boundary', async () => {
    const scene = openScene({
      source: SOURCE,
      rootScenePath: 'res://main.tscn',
      provider: { loadResource: async () => null },
    });
    try {
      const root = scene.getNode('.');
      await root.set('material', await scene.load('res://main.tscn::Cold'));
      for (const path of ['Child', 'Use', 'Use/Grandchild'])
        expect(await scene.getNode(path).get(PHASE)).toBe(0.375);
      for (const path of ['Plain/Alone', 'Top']) expect(await scene.getNode(path).get(PHASE)).toBe(0.875);
      expect(await scene.getNode('Empty/Masked').get(PHASE)).toEqual(NIL);
      await root.set('material', NIL);
      await root.set('material', await scene.load('res://main.tscn::Cold'));
      const child = scene.getNode('Child');
      await child.set(PHASE, 0.75);
      expect(await child.get(PHASE)).toBe(0.75);
      await child.set(PHASE, NIL);
      expect(await child.get(PHASE)).toBe(0.375);
    } finally {
      scene.dispose();
    }
  });
  it('takes the own material at a boundary and the actual parent material even when empty', async () => {
    const scene = openScene({
      source: SOURCE,
      rootScenePath: 'res://main.tscn',
      provider: { loadResource: async () => null },
    });
    try {
      for (const [path, expected] of [
        ['.', 0.375],
        ['Child', 0.375],
        ['Plain/Alone', 0.875],
        ['Top', 0.875],
        ['Empty/Masked', NIL],
        ['Use/Grandchild', 0.375],
      ] as const) {
        const node = scene.getNode(path);
        expect(await node.get(PHASE)).toEqual(expected);
        expect(await node.call('get_instance_shader_parameter', 'phase')).toEqual(expected);
      }
      scene.setSource(SOURCE.replace('phase = 0.375', 'phase = 0.125'));
      expect(await scene.getNode('Use/Grandchild').get(PHASE)).toBe(0.125);
    } finally {
      scene.dispose();
    }
  });
});
