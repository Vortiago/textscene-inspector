import { expect, it } from 'vitest';
import { mountScene } from '../../../r3f/testing/framedTarget';
import '../../base/node3d/index.r3f';
import '../path3d/index.r3f';
import './index.r3f';

it('only the direct Path3D child takes the sampled position', async () => {
  const renderer = await mountScene(`[gd_scene format=3]
[sub_resource type="Curve3D" id="Curve"]
_data = {"points": PackedVector3Array(0,0,0,0,0,0,0,0,0, 0,0,0,0,0,0,10,0,0), "tilts": PackedFloat32Array(0,0)}
[node name="Path" type="Path3D"]
curve = SubResource("Curve")
[node name="Direct" type="PathFollow3D" parent="."]
progress = 5.0
[node name="Plain" type="Node3D" parent="."]
[node name="Grandchild" type="PathFollow3D" parent="Plain"]
progress = 5.0
transform = Transform3D(1,0,0,0,1,0,0,0,1,7,8,9)
`);
  expect(renderer.scene.findByProps({ name: 'Direct' }).instance.position.toArray()).toEqual([5, 0, 0]);
  expect(renderer.scene.findByProps({ name: 'Grandchild' }).instance.position.toArray()).toEqual([7, 8, 9]);
  await renderer.unmount();
});
