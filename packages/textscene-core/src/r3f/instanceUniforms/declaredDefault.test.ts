import { describe, expect, it } from 'vitest';
import { holdInstanceDefaults } from './drawnDefaults.js';
import { InstanceUniforms } from '../../shaders/uniforms/instanceUniforms.js';
import { parsedShader } from '../../shaders/language/parseShader.js';
import '../sceneLiveTree.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';
import { resourcePipelineOf } from '../sceneResourcePipeline.js';

const PHASE = 'instance_shader_parameters/phase';
const MAIN = 'res://main.tscn';
const NIL = variant('null');
const SOURCE = `[gd_scene format=3]

[sub_resource type="Shader" id="Canvas"]
code = "shader_type canvas_item; instance uniform float phase = 0.375; instance uniform vec2 slope = vec2(0.5, -0.25); uniform float local_value = 0.125;"

[sub_resource type="ShaderMaterial" id="Ink"]
shader = SubResource("Canvas")

[sub_resource type="Shader" id="Spatial"]
code = "shader_type spatial; instance uniform float phase = 0.625; instance uniform bool lit = true;"

[sub_resource type="ShaderMaterial" id="Surface"]
shader = SubResource("Spatial")

[sub_resource type="Shader" id="Spatial2"]
code = "shader_type spatial; instance uniform float phase = 0.875; instance uniform int index_value = 7;"

[sub_resource type="ShaderMaterial" id="Coat"]
shader = SubResource("Spatial2")

[sub_resource type="BoxMesh" id="Box"]
material = SubResource("Surface")

[sub_resource type="MultiMesh" id="Many"]
transform_format = 1
mesh = SubResource("Box")

[sub_resource type="Gradient" id="Ramp"]

[sub_resource type="GradientTexture2D" id="Icon"]
gradient = SubResource("Ramp")

[node name="Main" type="Node"]

[node name="Faded" type="ColorRect" parent="."]
modulate = Color(1, 1, 1, 0)
material = SubResource("Ink")

[node name="Child" type="Node2D" parent="Faded"]
use_parent_material = true

[node name="Hidden" type="Node2D" parent="."]
visible = false
material = SubResource("Ink")

[node name="Shape" type="MeshInstance3D" parent="."]
visible = false
mesh = SubResource("Box")
material_overlay = SubResource("Coat")

[node name="Empty" type="MeshInstance3D" parent="."]
material_override = SubResource("Surface")

[node name="Override" type="MeshInstance3D" parent="."]
mesh = SubResource("Box")
surface_material_override/0 = SubResource("Coat")

[node name="Instances" type="MultiMeshInstance3D" parent="."]
multimesh = SubResource("Many")

[node name="Own" type="CSGMesh3D" parent="."]
visible = false
mesh = SubResource("Box")
material = SubResource("Coat")

[node name="Surface" type="CSGMesh3D" parent="."]
mesh = SubResource("Box")

[node name="CSGOverride" type="CSGMesh3D" parent="."]
mesh = SubResource("Box")
material = SubResource("Coat")
material_override = SubResource("Surface")

[node name="CSGEmpty" type="CSGMesh3D" parent="."]
material = SubResource("Coat")

[node name="Extra" type="CSGMesh3D" parent="."]
mesh = SubResource("Box")
material = SubResource("Coat")
material_overlay = SubResource("Surface")

[node name="CSGShape" type="CSGBox3D" parent="."]
material = SubResource("Coat")

[node name="Picture" type="Sprite3D" parent="."]
texture = SubResource("Icon")
material_override = SubResource("Surface")

[node name="HiddenPicture" type="Sprite3D" parent="."]
visible = false
texture = SubResource("Icon")
material_overlay = SubResource("Surface")
`;

function hiddenScene() {
  return openScene({ source: SOURCE, rootScenePath: MAIN, provider: { loadResource: async () => null } });
}

describe('instance defaults without a mounted view', () => {
  it('reads a hidden, transparent or inherited material, including resets and source edits', async () => {
    const scene = hiddenScene();
    try {
      for (const path of ['Faded', 'Faded/Child', 'Hidden']) {
        const item = scene.getNode(path);
        expect(await item.get(PHASE), path).toBe(0.375);
        expect(await item.call('get_instance_shader_parameter', 'slope')).toEqual(
          variant('Vector2(0.5, -0.25)')
        );
        expect(await item.get('instance_shader_parameters/local_value')).toEqual(NIL);
        await item.set(PHASE, 0.75);
        expect(await item.call('get_instance_shader_parameter', 'phase')).toBe(0.75);
        await item.call('set_instance_shader_parameter', 'phase', NIL);
        expect(await item.get(PHASE)).toBe(0.375);
      }
      scene.setSource(SOURCE.replace('0.375', '0.125'));
      expect(await scene.getNode('Faded').get(PHASE)).toBe(0.125);
    } finally {
      scene.dispose();
    }
  });

  it('reads the first declaring surface, override or overlay on an instance with a base', async () => {
    const scene = hiddenScene();
    try {
      const shape = scene.getNode('Shape');
      expect(await shape.get(PHASE)).toBe(0.625);
      expect(await shape.call('get_instance_shader_parameter', 'lit')).toBe(true);
      expect(await shape.call('get_instance_shader_parameter', 'index_value')).toBe(7);
      expect(await scene.getNode('Override').get(PHASE)).toBe(0.875);
      expect(await scene.getNode('Instances').get(PHASE)).toBe(0.625);
      const empty = scene.getNode('Empty');
      expect(await empty.get(PHASE)).toEqual(NIL);
      expect(await empty.set('mesh', await scene.load(MAIN + '::Box'))).toBe(true);
      expect(await empty.get(PHASE)).toBe(0.625);
      expect(await shape.set('material_override', await scene.load(MAIN + '::Coat'))).toBe(true);
      expect(await shape.get(PHASE)).toBe(0.625);
      expect(await shape.call('get_instance_shader_parameter', 'lit')).toBe(true);
      await shape.set(PHASE, NIL);
      expect(await shape.get(PHASE)).toBe(0.875);
      scene.setSource(SOURCE.replace('phase = 0.625', 'phase = 0.5'));
      expect(await scene.getNode('Shape').get(PHASE)).toBe(0.5);
    } finally {
      scene.dispose();
    }
  });

  it('uses a CSG mesh material ahead of its surface and retains the old value until reset', async () => {
    const scene = hiddenScene();
    try {
      const own = scene.getNode('Own');
      expect(await own.get(PHASE)).toBe(0.875);
      expect(await own.call('get_instance_shader_parameter', 'lit')).toEqual(NIL);
      expect(await own.call('get_instance_shader_parameter', 'index_value')).toBe(7);
      expect(await scene.getNode('Surface').get(PHASE)).toBe(0.625);
      expect(await scene.getNode('CSGOverride').get(PHASE)).toBe(0.625);
      expect(await scene.getNode('CSGEmpty').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('CSGShape').get(PHASE)).toBe(0.875);
      const extra = scene.getNode('Extra');
      expect(await extra.get(PHASE)).toBe(0.875);
      expect(await extra.call('get_instance_shader_parameter', 'lit')).toBe(true);
      expect(await own.set('material', NIL)).toBe(true);
      expect(await own.get(PHASE)).toBe(0.875);
      expect(await own.call('get_instance_shader_parameter', 'lit')).toBe(true);
      await own.set(PHASE, NIL);
      expect(await own.get(PHASE)).toBe(0.625);
    } finally {
      scene.dispose();
    }
  });

  it.each([
    ['Picture', 'material_override'],
    ['HiddenPicture', 'material_overlay'],
  ] as const)('retains the slots of %s when its texture is removed before any getter', async (path, key) => {
    const scene = hiddenScene();
    try {
      const item = scene.getNode(path);
      expect(await item.set('texture', NIL)).toBe(true);
      expect(await item.get(PHASE)).toBe(0.625);
      expect(await item.call('get_instance_shader_parameter', 'lit')).toBe(true);
      await item.set(key, await scene.load(MAIN + '::Coat'));
      await item.call('set_instance_shader_parameter', 'phase', NIL);
      expect(await item.call('get_instance_shader_parameter', 'phase')).toBe(0.625);
      expect(await item.call('get_instance_shader_parameter', 'index_value')).toEqual(NIL);
      await item.set('texture', await scene.load(MAIN + '::Icon'));
      expect(await item.get(PHASE)).toBe(0.625);
      expect(await item.call('get_instance_shader_parameter', 'index_value')).toBe(7);
      await item.set(PHASE, NIL);
      expect(await item.get(PHASE)).toBe(0.875);
      scene.setSource(SOURCE.replace('0.625', '0.5'));
      expect(await scene.getNode(path).get(PHASE)).toBe(0.5);
    } finally {
      scene.dispose();
    }
  });

  it('keeps the last slot default through removal and a reset until the scene is replaced', async () => {
    const scene = hiddenScene();
    try {
      for (const [path, key, phase] of [
        ['Hidden', 'material', 0.375],
        ['Override', 'mesh', 0.875],
        ['Picture', 'texture', 0.625],
      ] as const) {
        const item = scene.getNode(path);
        await item.set(PHASE, 0.125);
        await item.set(key, NIL);
        expect(await item.get(PHASE)).toBe(0.125);
        await item.set(PHASE, NIL);
        expect(await item.get(PHASE)).toBe(phase);
      }
      scene.setSource(SOURCE.replaceAll('material = SubResource("Ink")', ''));
      expect(await scene.getNode('Hidden').get(PHASE)).toEqual(NIL);
    } finally {
      scene.dispose();
    }
  });

  it('reads a reset against the new material even before the old draw leaves', async () => {
    const scene = hiddenScene();
    const slots = new InstanceUniforms();
    const { tree } = parsedShader('shader_type spatial; instance uniform float phase = 0.625;');
    slots.materialsAppend(tree.uniforms);
    const release = holdInstanceDefaults(scene.parse().sceneGraph!, 'Main/Shape', slots);
    try {
      const shape = scene.getNode('Shape');
      await shape.set(PHASE, 0.125);
      await shape.set('material_override', await scene.load(MAIN + '::Coat'));
      expect(await shape.get(PHASE)).toBe(0.125);
      await shape.call('set_instance_shader_parameter', 'phase', NIL);
      expect(await shape.get(PHASE)).toBe(0.875);
    } finally {
      release();
      scene.dispose();
    }
  });

  it('follows external materials, shader includes and provider edits each time', async () => {
    const source = `[gd_scene format=3]
[ext_resource type="ShaderMaterial" path="res://ink.tres" id="Ink"]

[node name="Hidden" type="Node2D"]
visible = false
material = ExtResource("Ink")
`;
    const include = 'res://code/phase.gdshaderinc';
    const files: Record<string, string> = {
      'res://ink.tres': `[gd_resource type="ShaderMaterial" format=3]
[ext_resource type="Shader" path="res://code/main.gdshader" id="Shader"]
[resource]
shader = ExtResource("Shader")
`,
      'res://code/main.gdshader': 'shader_type canvas_item;\n#include "phase.gdshaderinc"\n',
      [include]: 'instance uniform float phase = 0.25;\n',
    };
    let changed!: (path: string) => void;
    const scene = openScene({
      source,
      rootScenePath: MAIN,
      provider: {
        loadResource: async (path) => files[path] ?? null,
        watch: (listener) => {
          changed = listener;
          return () => {};
        },
      },
    });
    const release = resourcePipelineOf(scene).hold();
    try {
      const node = scene.getNode('.');
      expect(await node.get(PHASE)).toBe(0.25);
      files[include] = 'instance uniform float phase = 0.75;\n';
      changed(include);
      expect(await node.get(PHASE)).toBe(0.75);
      files[include] = 'instance uniform float phase = ;\n';
      changed(include);
      expect(await node.get(PHASE)).toEqual(NIL);
      files[include] = 'instance uniform float phase = 0.5;\n';
      changed(include);
      expect(await node.get(PHASE)).toBe(0.5);
    } finally {
      release();
      scene.dispose();
    }
  });
});
