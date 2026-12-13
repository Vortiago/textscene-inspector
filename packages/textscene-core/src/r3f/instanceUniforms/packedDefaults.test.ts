import { describe, expect, it, vi } from 'vitest';
import '../sceneLiveTree.js';
import { resourcePipelineOf } from '../sceneResourcePipeline.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';

const PHASE = 'instance_shader_parameters/phase';
const NIL = variant('null');
const MAIN = 'res://main.tscn';
const SOURCE = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://packedbox.tscn" id="Box"]
[ext_resource type="PackedScene" path="res://packedbranch.tscn" id="Branch"]
[ext_resource type="PackedScene" path="res://packedother.tscn" id="Other"]

[node name="Root" type="Node3D"]

[node name="Combined" type="CSGCombiner3D" parent="."]

[node name="Piece" parent="Combined" instance=ExtResource("Box")]

[node name="Nested" type="CSGCombiner3D" parent="."]

[node name="Part" parent="Nested" instance=ExtResource("Branch")]

[node name="Local" type="CSGCombiner3D" parent="."]

[node name="Inner" type="CSGCombiner3D" parent="Local"]

[node name="Piece" parent="Local/Inner" instance=ExtResource("Box")]

[node name="Cut" type="CSGCombiner3D" parent="."]

[node name="Other" parent="Cut" instance=ExtResource("Other")]

[node name="Hidden" type="CSGCombiner3D" parent="."]

[node name="Part" parent="Hidden" instance=ExtResource("Branch")]
visible = false
`;
const files: Record<string, string> = {
  'res://packedbox.tscn': `[gd_scene format=3]

[sub_resource type="Shader" id="Shader"]
code = "shader_type spatial; instance uniform float phase = 0.625; instance uniform bool lit = true; void fragment(){ ALBEDO = vec3(phase); }"

[sub_resource type="ShaderMaterial" id="Paint"]
shader = SubResource("Shader")

[node name="Solid" type="CSGBox3D"]
material = SubResource("Paint")
`,
  'res://packedbase.tscn': `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://packedbox.tscn" id="Box"]

[node name="Inherited" instance=ExtResource("Box")]
`,
  'res://packedbranch.tscn': `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://packedbase.tscn" id="Inherited"]

[node name="Branch" type="CSGCombiner3D"]

[node name="Leaf" parent="." instance=ExtResource("Inherited")]
`,
  'res://packedother.tscn': `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://packedbox.tscn" id="Box"]

[node name="Other" type="Node3D"]

[node name="Separate" parent="." instance=ExtResource("Box")]
`,
};

function open(source = SOURCE) {
  const loadResource = vi.fn(async (path: string) => files[path] ?? null);
  const scene = openScene({ source, rootScenePath: MAIN, provider: { loadResource } });
  return { scene, loadResource };
}

describe('packed CSG contributions without a view', () => {
  it('retains the packed surface value when a local brush is hidden before the first getter', async () => {
    const { scene } = open();
    try {
      const root = scene.getNode('Local');
      expect(await scene.getNode('Local/Inner').set('visible', false)).toBe(true);
      expect(await root.get(PHASE)).toBe(0.625);
      expect(await root.set(PHASE, NIL)).toBe(true);
      expect(await root.call('get_instance_shader_parameter', 'phase')).toBe(0.625);
    } finally {
      scene.dispose();
    }
  });

  it('settles a missing packed child once without blocking a contributing sibling', async () => {
    const source =
      SOURCE.replace(
        '[gd_scene format=3]',
        '[gd_scene format=3]\n[ext_resource type="PackedScene" path="res://missing.tscn" id="Missing"]'
      ) + '\n[node name="Missing" parent="Combined" instance=ExtResource("Missing")]\n';
    const { scene, loadResource } = open(source);
    try {
      const root = scene.getNode('Combined');
      expect(await root.get(PHASE)).toBe(0.625);
      expect(await root.call('get_instance_shader_parameter', 'lit')).toBe(true);
      expect(loadResource.mock.calls.filter(([p]) => p === 'res://missing.tscn')).toHaveLength(1);
    } finally {
      scene.dispose();
    }
  });

  it('refreshes a nested packed brush on provider changes, including removal and return', async () => {
    const box = 'res://packedbox.tscn';
    const brush = files[box]!;
    let active: string | null = brush;
    let changed!: (path: string) => void;
    const scene = openScene({
      source: SOURCE,
      rootScenePath: MAIN,
      provider: {
        loadResource: async (path) => (path === box ? active : (files[path] ?? null)),
        watch: (listener) => {
          changed = listener;
          return () => {};
        },
      },
    });
    const release = resourcePipelineOf(scene).hold();
    try {
      const root = scene.getNode('Nested');
      expect(await root.get(PHASE)).toBe(0.625);
      active = brush.replace('0.625', '0.375');
      changed(box);
      expect(await root.get(PHASE)).toBe(0.375);
      active = null;
      changed(box);
      expect(await root.get(PHASE)).toEqual(NIL);
      active = brush;
      changed(box);
      expect(await root.get(PHASE)).toBe(0.625);
    } finally {
      release();
      scene.dispose();
    }
  });

  it('waits for a root override before deciding whether any child brush needs loading', async () => {
    const source = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://packedbox.tscn" id="Box"]
[ext_resource type="ShaderMaterial" path="res://override.tres" id="Override"]

[node name="Root" type="CSGCombiner3D"]
material_override = ExtResource("Override")

[node name="Piece" parent="." instance=ExtResource("Box")]
`;
    const override = `[gd_resource type="ShaderMaterial" format=3]
[sub_resource type="Shader" id="Paint"]
code = "shader_type spatial; instance uniform float phase = 0.25;"
[resource]
shader = SubResource("Paint")
`;
    const loadResource = vi.fn(async (path: string) =>
      path === 'res://override.tres' ? override : (files[path] ?? null)
    );
    const scene = openScene({ source, rootScenePath: MAIN, provider: { loadResource } });
    try {
      expect(await scene.getNode('.').get(PHASE)).toBe(0.25);
      expect(loadResource).not.toHaveBeenCalledWith('res://packedbox.tscn', 'PackedScene');
    } finally {
      scene.dispose();
    }
  });

  it.each(['Combined', 'Nested', 'Local'])('resolves %s on the first concurrent reads', async (path) => {
    const { scene, loadResource } = open();
    try {
      const root = scene.getNode(path);
      expect(
        await Promise.all([
          root.get(PHASE),
          root.call('get_instance_shader_parameter', 'phase'),
          root.call('get_instance_shader_parameter', 'lit'),
        ])
      ).toEqual([0.625, 0.625, true]);
      expect(loadResource.mock.calls.filter(([p]) => p === 'res://packedbox.tscn')).toHaveLength(1);
      expect(await root.get(PHASE)).toBe(0.625);
      expect(loadResource).not.toHaveBeenCalledWith('res://packedother.tscn', 'PackedScene');
    } finally {
      scene.dispose();
    }
  });

  it('stops at the first non-CSG instance and skips a hidden packed branch', async () => {
    const { scene, loadResource } = open();
    try {
      expect(await scene.getNode('Cut').get(PHASE)).toEqual(NIL);
      expect(loadResource).toHaveBeenCalledWith('res://packedother.tscn', 'PackedScene');
      expect(await scene.getNode('Hidden').get(PHASE)).toEqual(NIL);
      expect(loadResource).not.toHaveBeenCalledWith('res://packedbranch.tscn', 'PackedScene');
      expect(loadResource).not.toHaveBeenCalledWith('res://packedbox.tscn', 'PackedScene');
    } finally {
      scene.dispose();
    }
  });
});
