import ReactThreeTestRenderer from '@react-three/test-renderer';
import { expect, it } from 'vitest';
import { TscnParser } from '../../../parser/TscnParser';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { mountScene } from '../../../r3f/testing/framedTarget';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import '../../base/node2d/index.r3f';
import '../path2d/index.r3f';
import './index.r3f';

const SCENE = `[gd_scene format=3]

[sub_resource type="Curve2D" id="Curve"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,10,0)}
point_count = 2

[node name="Path" type="Path2D"]
curve = SubResource("Curve")

[node name="Direct" type="PathFollow2D" parent="."]
progress = 5.0

[node name="Plain" type="Node2D" parent="."]

[node name="Grandchild" type="PathFollow2D" parent="Plain"]
position = Vector2(7, 8)
progress = 5.0
`;

it('samples the curve only for a direct child of Path2D', async () => {
  const renderer = await mountScene(SCENE);
  try {
    const direct = renderer.scene.findByProps({ name: 'Direct' }).instance;
    const grandchild = renderer.scene.findByProps({ name: 'Grandchild' }).instance;
    expect(direct.position.toArray()).toEqual([5, 0, 0]);
    expect(grandchild.position.toArray()).toEqual([7, -8, 0]);
  } finally {
    await renderer.unmount();
  }
});

it('binds to the immediate path within an instanced scene', async () => {
  const parser = new TscnParser();
  const host = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://track.tscn" id="Track"]
[node name="Host" type="Node2D"]
[node name="Instance" parent="." instance=ExtResource("Track")]
`);
  const track = parser.parse(`[gd_scene format=3]
[sub_resource type="Curve2D" id="Horizontal"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,10,0)}
point_count = 2
[sub_resource type="Curve2D" id="Vertical"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,0,10)}
point_count = 2
[node name="Track" type="Path2D"]
curve = SubResource("Horizontal")
[node name="OuterFollower" type="PathFollow2D" parent="."]
progress = 5.0
[node name="Nested" type="Path2D" parent="."]
curve = SubResource("Vertical")
[node name="InnerFollower" type="PathFollow2D" parent="Nested"]
progress = 5.0
[node name="Plain" type="Node2D" parent="Nested"]
[node name="IndirectFollower" type="PathFollow2D" parent="Nested/Plain"]
position = Vector2(7, 8)
rotation = 0.25
scale = Vector2(2, 3)
progress = 5.0
[node name="Empty" type="Path2D" parent="."]
[node name="EmptyFollower" type="PathFollow2D" parent="Empty"]
position = Vector2(3, 4)
progress = 5.0
`);
  const fake = createFakeResourceLoader();
  fake.scenes.seed('res://track.tscn', track);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack scene={host} loader={fake.loader} workspace="2d">
      <NodeDispatcher nodes={host.nodes} />
    </SceneStack>
  );
  try {
    await settleLoads();
    const outer = renderer.scene.findByProps({ name: 'OuterFollower' }).instance;
    const inner = renderer.scene.findByProps({ name: 'InnerFollower' }).instance;
    const indirect = renderer.scene.findByProps({ name: 'IndirectFollower' }).instance;
    const empty = renderer.scene.findByProps({ name: 'EmptyFollower' }).instance;
    expect(outer.position.toArray()).toEqual([5, 0, 0]);
    expect(inner.position.toArray()).toEqual([0, -5, 0]);
    expect(indirect.position.toArray()).toEqual([7, -8, 0]);
    expect(indirect.rotation.z).toBeCloseTo(-0.25);
    expect(indirect.scale.toArray()).toEqual([2, 3, 1]);
    expect(empty.position.toArray()).toEqual([3, -4, 0]);
  } finally {
    await renderer.unmount();
  }
});
