import { describe, expect, it } from 'vitest';
import '../sceneLiveTree.js';
import { openScene } from '../../scene/openScene.js';
import { variant } from '../../scene/variant.js';

const PHASE = 'instance_shader_parameters/phase';
const AWAY = variant('Vector3(4, 0, 0)');
const SOURCE = `[gd_scene format=3]

[sub_resource type="Shader" id="Spatial"]
code = "shader_type spatial; instance uniform float phase = 0.625;"

[sub_resource type="ShaderMaterial" id="Surface"]
shader = SubResource("Spatial")

[node name="Main" type="Node3D"]

[node name="Combined" type="CSGBox3D" parent="."]
material = SubResource("Surface")

[node name="Tool" type="CSGBox3D" parent="Combined"]
size = Vector3(2, 2, 2)
operation = 1

[node name="Controls" type="Node3D" parent="."]

[node name="Move" type="RemoteTransform3D" parent="Controls"]
remote_path = NodePath("../../Combined/Tool")

[node name="Far" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,4,0,0)
`;

function open(source = SOURCE) {
  return openScene({
    source,
    rootScenePath: 'res://main.tscn',
    provider: { loadResource: async () => null },
  });
}

describe('CSG surfaces moved through RemoteTransform3D before the first draw', () => {
  it.each([
    ['Controls/Move', 'position', AWAY],
    ['Controls', 'position', AWAY],
    ['Far', 'remote_path', variant('NodePath("../Combined/Tool")')],
  ] as const)('keeps the intersected surface default on %s.%s', async (path, property, value) => {
    const scene = open();
    try {
      expect(await scene.getNode(path).set(property, value)).toBe(true);
      const combined = scene.getNode('Combined');
      expect(await combined.get(PHASE)).toBe(0.625);
      expect(await combined.call('get_instance_shader_parameter', 'phase')).toBe(0.625);
      await combined.set(PHASE, variant('null'));
      expect(await combined.get(PHASE)).toBe(0.625);
      scene.setSource(SOURCE.replace('phase = 0.625', 'phase = 0.75'));
      expect(await scene.getNode('Combined').get(PHASE)).toBe(0.75);
    } finally {
      scene.dispose();
    }
  });

  it('keeps the default when a relay moves in local coordinates after a flag change', async () => {
    const scene = open();
    try {
      const move = scene.getNode('Controls/Move');
      await move.set('use_global_coordinates', false);
      await move.set('position', AWAY);
      expect(await scene.getNode('Combined').get(PHASE)).toBe(0.625);
    } finally {
      scene.dispose();
    }
  });

  it('can reach multiple roots through one moving parent and chained relays', async () => {
    const scene = open(
      SOURCE +
        `
[node name="Other" type="CSGBox3D" parent="."]
material = SubResource("Surface")

[node name="Tool" type="CSGBox3D" parent="Other"]
size = Vector3(2, 2, 2)
operation = 1

[node name="Forward" type="RemoteTransform3D" parent="."]
remote_path = NodePath("../Other/Tool")

[node name="Also" type="RemoteTransform3D" parent="Controls"]
remote_path = NodePath("../../Forward")
`
    );
    try {
      await scene.getNode('Controls').set('position', AWAY);
      for (const path of ['Combined', 'Other']) {
        expect(await scene.getNode(path).get(PHASE)).toBe(0.625);
      }
    } finally {
      scene.dispose();
    }
  });
});
