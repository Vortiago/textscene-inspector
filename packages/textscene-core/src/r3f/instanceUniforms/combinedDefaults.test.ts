import { describe, expect, it, vi } from 'vitest';
import { fixtureFontBytes } from '../controls/native/text/sfntOutlines.testkit.js';
import '../sceneLiveTree.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';

// The bytes and outlines are real. The test browser has no native FontFace or canvas.
vi.mock(
  '../controls/native/text/sceneFontLoad',
  () => import('../controls/native/testing/sceneFontLoadStub')
);

const PHASE = 'instance_shader_parameters/phase';
const NIL = variant('null');
const MAIN = 'res://main.tscn';
const SOURCE = `[gd_scene format=3]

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

[node name="Main" type="Node"]

[node name="Combined" type="CSGCombiner3D" parent="."]
visible = false

[node name="Hidden" type="CSGBox3D" parent="Combined"]
visible = false
material = SubResource("Coat")

[node name="One" type="CSGBox3D" parent="Combined"]
material = SubResource("Surface")

[node name="Separate" type="Node3D" parent="Combined"]

[node name="Island" type="CSGBox3D" parent="Combined/Separate"]
material = SubResource("Coat")

[node name="Nested" type="CSGCombiner3D" parent="."]

[node name="Mid" type="CSGCombiner3D" parent="Nested"]

[node name="Leaf" type="CSGMesh3D" parent="Nested/Mid"]
mesh = SubResource("Box")
material = SubResource("Coat")

[node name="Union" type="CSGBox3D" parent="."]
size = Vector3(4, 4, 4)
material = SubResource("Surface")

[node name="Inside" type="CSGBox3D" parent="Union"]
material = SubResource("Coat")

[node name="Cut" type="CSGBox3D" parent="."]
size = Vector3(4, 4, 4)
material = SubResource("Surface")

[node name="Cutter" type="CSGBox3D" parent="Cut"]
operation = 2
material = SubResource("Coat")

[node name="Intersect" type="CSGBox3D" parent="."]
material = SubResource("Surface")

[node name="Other" type="CSGBox3D" parent="Intersect"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 0, 0)
operation = 1
material = SubResource("Coat")

[node name="Paint" type="CSGCombiner3D" parent="."]
material_override = SubResource("Coat")
material_overlay = SubResource("Surface")

[node name="Base" type="CSGBox3D" parent="Paint"]
material = SubResource("Surface")

[node name="Both" type="CSGCombiner3D" parent="."]

[node name="A" type="CSGBox3D" parent="Both"]
material = SubResource("Coat")

[node name="B" type="CSGBox3D" parent="Both"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
material = SubResource("Surface")

[node name="None" type="CSGCombiner3D" parent="."]

[node name="Take" type="CSGBox3D" parent="None"]
operation = 2
material = SubResource("Surface")

[node name="Driven" type="CSGBox3D" parent="."]
material = SubResource("Surface")

[node name="Tool" type="CSGBox3D" parent="Driven"]
operation = 1
material = SubResource("Coat")

[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 6, 0, 0)
remote_path = NodePath("../Driven/Tool")
`;

function open() {
  return openScene({ source: SOURCE, rootScenePath: MAIN, provider: { loadResource: async () => null } });
}

const SHAPES = `[gd_scene format=3]

[sub_resource type="Shader" id="Spatial"]
code = "shader_type spatial; instance uniform float phase = 0.625;"

[sub_resource type="ShaderMaterial" id="Surface"]
shader = SubResource("Spatial")

[sub_resource type="TextMesh" id="Letters"]
material = SubResource("Surface")
text = "T"

[node name="Main" type="Node3D"]

[node name="Combined" type="CSGCombiner3D" parent="."]

[node name="Letters" type="CSGMesh3D" parent="Combined"]
mesh = SubResource("Letters")

[node name="Overlap" type="CSGBox3D" parent="."]
material = SubResource("Surface")
size = Vector3(1.0, 1.0, 1.0)

[node name="Tool" type="CSGBox3D" parent="Overlap"]
operation = 1
size = Vector3(2.0, 2.0, 2.0)
`;

function openShapes() {
  return openScene({ source: SHAPES, rootScenePath: MAIN, provider: { loadResource: async () => null } });
}

describe('instance parameters of combined CSG geometry without a view', () => {
  it.each([
    ['position', 'Vector3(4, 0, 0)'],
    ['global_position', 'Vector3(-4, 0, 0)'],
    ['global_transform', 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 4, 0, 0)'],
    ['transform', 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, -4, 0, 0)'],
    ['scale', 'Vector3(0.125, 0.125, 0.125)'],
    ['size', 'Vector3(0.25, 0.25, 0.25)'],
  ])(
    'preserves the root default when a child changes its contribution through %s',
    async (property, value) => {
      const scene = openShapes();
      try {
        const root = scene.getNode('Overlap');
        const tool = scene.getNode('Overlap/Tool');
        expect(await tool.set(property, variant(value))).toBe(true);
        expect(await root.get(PHASE)).toBe(0.625);
        expect(await root.call('get_instance_shader_parameter', 'phase')).toBe(0.625);
        expect(await tool.get(PHASE)).toEqual(NIL);
      } finally {
        scene.dispose();
      }
    }
  );

  it('waits for TextMesh outlines before returning the first and concurrent reads of the combiner', async () => {
    const scene = openShapes();
    try {
      const root = scene.getNode('Combined');
      expect(
        await Promise.all([root.get(PHASE), root.call('get_instance_shader_parameter', 'phase')])
      ).toEqual([0.625, 0.625]);
      expect(await root.get(PHASE)).toBe(0.625);
      expect(await scene.getNode('Combined/Letters').get(PHASE)).toEqual(NIL);
      scene.setSource(SHAPES.replace('phase = 0.625', 'phase = 0.5'));
      expect(await scene.getNode('Combined').get(PHASE)).toBe(0.5);
    } finally {
      scene.dispose();
    }
  });
  it('loads the external TextMesh font before selecting a surface, once for concurrent getters', async () => {
    const source = SHAPES.replace(
      '[gd_scene format=3]',
      `[gd_scene format=3]
[ext_resource type="FontFile" path="res://face.ttf" id="F"]`
    ).replace(
      'text = "T"',
      `font = ExtResource("F")
text = "T"`
    );
    let reads = 0;
    const scene = openScene({
      source,
      rootScenePath: MAIN,
      provider: {
        async loadResource(path) {
          if (path !== 'res://face.ttf') return null;
          reads++;
          return fixtureFontBytes('open-sans-semibold-subset.ttf');
        },
      },
    });
    try {
      const root = scene.getNode('Combined');
      expect(await Promise.all([root.get(PHASE), root.get(PHASE)])).toEqual([0.625, 0.625]);
      expect(reads).toBe(1);
      expect(await root.get(PHASE)).toBe(0.625);
      expect(reads).toBe(1);
    } finally {
      scene.dispose();
    }
  });

  it('assigns contributing materials to the root across combiners but never across a plain child', async () => {
    const scene = open();
    try {
      const combined = scene.getNode('Combined');
      expect(await combined.get(PHASE)).toBe(0.625);
      expect(await combined.call('get_instance_shader_parameter', 'index_value')).toEqual(NIL);
      expect(await scene.getNode('Combined/One').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('Combined/Hidden').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('Combined/Separate/Island').get(PHASE)).toBe(0.875);
      expect(await scene.getNode('Nested').call('get_instance_shader_parameter', 'phase')).toBe(0.875);
      expect(await scene.getNode('Nested/Mid').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('Nested/Mid/Leaf').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('Both').get(PHASE)).toBe(0.875);
      expect(await scene.getNode('Both').call('get_instance_shader_parameter', 'lit')).toBe(true);
      expect(await scene.getNode('Paint').get(PHASE)).toBe(0.875);
      expect(await scene.getNode('Paint').call('get_instance_shader_parameter', 'lit')).toBe(true);
    } finally {
      scene.dispose();
    }
  });

  it('reads only surfaces that survive the operation', async () => {
    const scene = open();
    try {
      expect(await scene.getNode('Union').get(PHASE)).toBe(0.625);
      expect(await scene.getNode('Union').call('get_instance_shader_parameter', 'index_value')).toEqual(NIL);
      expect(await scene.getNode('Cut').get(PHASE)).toBe(0.625);
      expect(await scene.getNode('Cut').call('get_instance_shader_parameter', 'index_value')).toBe(7);
      expect(await scene.getNode('Intersect').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('None').get(PHASE)).toEqual(NIL);
      expect(await scene.getNode('Driven').get(PHASE)).toEqual(NIL);
      scene.setSource(SOURCE.replace('6, 0, 0)', '0, 0, 0)'));
      expect(await scene.getNode('Driven').get(PHASE)).toBe(0.625);
    } finally {
      scene.dispose();
    }
  });

  it('reads a mesh file assigned to a visible child without a mounted draw', async () => {
    const source = `[gd_scene format=3]

[ext_resource type="BoxMesh" path="res://box.tres" id="Box"]

[node name="Main" type="CSGCombiner3D"]

[node name="Part" type="CSGMesh3D" parent="."]
mesh = ExtResource("Box")
`;
    const mesh = `[gd_resource type="BoxMesh" format=3]
[ext_resource type="ShaderMaterial" path="res://paint.tres" id="Paint"]
[resource]
material = ExtResource("Paint")
`;
    const files: Record<string, string> = {
      'res://box.tres': mesh,
      'res://paint.tres': `[gd_resource type="ShaderMaterial" format=3]
[sub_resource type="Shader" id="Shade"]
code = "shader_type spatial; instance uniform float phase = 0.25;"
[resource]
shader = SubResource("Shade")
`,
    };
    const scene = openScene({
      source,
      rootScenePath: MAIN,
      provider: { loadResource: async (path) => files[path] ?? null },
    });
    try {
      expect(await scene.getNode('.').get(PHASE)).toBe(0.25);
      expect(await scene.getNode('Part').get(PHASE)).toEqual(NIL);
    } finally {
      scene.dispose();
    }
  });

  it('preserves root values until reset when a contributing material changes', async () => {
    const scene = open();
    try {
      const combined = scene.getNode('Combined');
      const one = scene.getNode('Combined/One');
      expect(await one.set('material', await scene.load(MAIN + '::Coat'))).toBe(true);
      expect(await combined.get(PHASE)).toBe(0.625);
      expect(await one.get(PHASE)).toEqual(NIL);
      expect(await combined.call('get_instance_shader_parameter', 'index_value')).toBe(7);
      await combined.set(PHASE, NIL);
      expect(await combined.get(PHASE)).toBe(0.875);
      await one.set('visible', false);
      expect(await combined.get(PHASE)).toBe(0.875);
      await combined.set(PHASE, NIL);
      expect(await combined.get(PHASE)).toBe(0.875);
      await one.set('material', await scene.load(MAIN + '::Surface'));
      await one.set('visible', true);
      expect(await combined.get(PHASE)).toBe(0.875);
      await combined.set(PHASE, NIL);
      expect(await combined.get(PHASE)).toBe(0.625);
      scene.setSource(SOURCE.replace('phase = 0.625', 'phase = 0.5'));
      expect(await scene.getNode('Combined').get(PHASE)).toBe(0.5);
    } finally {
      scene.dispose();
    }
  });
});
