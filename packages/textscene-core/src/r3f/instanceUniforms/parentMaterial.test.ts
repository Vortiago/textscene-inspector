import { describe, expect, it } from 'vitest';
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
