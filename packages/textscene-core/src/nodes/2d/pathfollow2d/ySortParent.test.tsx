import ReactThreeTestRenderer from '@react-three/test-renderer';
import { expect, it } from 'vitest';
import { TscnParser } from '../../../parser/TscnParser';
import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import '../../base/node2d/index.r3f';
import '../path2d/index.r3f';
import './index.r3f';

const FOLLOWER_PROPERTIES = `position = Vector2(7, 8)
progress = 5.0`;
const AUTHORED_FOLLOWER = `[node name="Direct" type="PathFollow2D" parent="Inner"]
${FOLLOWER_PROPERTIES}`;
const INSTANCED_FOLLOWER = '[node name="Direct" parent="Inner" instance=ExtResource("Follower")]';

it.each([
  { placement: 'a shared curve', curve: 'Horizontal', follower: AUTHORED_FOLLOWER, position: [5, 0, 0] },
  { placement: 'a different curve', curve: 'Vertical', follower: AUTHORED_FOLLOWER, position: [0, -5, 0] },
  {
    placement: 'an instanced follower',
    curve: 'Vertical',
    follower: INSTANCED_FOLLOWER,
    position: [0, -5, 0],
  },
])('samples the lifted Path2D parent with $placement', async ({ curve, follower, position }) => {
  const parser = new TscnParser();
  const scene = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://follower.tscn" id="Follower"]
[sub_resource type="Curve2D" id="Horizontal"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,10,0)}
point_count = 2
[sub_resource type="Curve2D" id="Vertical"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,0,10)}
point_count = 2
[node name="Outer" type="Path2D"]
curve = SubResource("Horizontal")
y_sort_enabled = true
[node name="Inner" type="Path2D" parent="."]
curve = SubResource("${curve}")
y_sort_enabled = true
${follower}
`);
  const fake = createFakeResourceLoader();
  fake.scenes.seed(
    'res://follower.tscn',
    parser.parse(`[gd_scene format=3]
[node name="Follower" type="PathFollow2D"]
${FOLLOWER_PROPERTIES}
`)
  );
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack scene={scene} loader={fake.loader} workspace="2d">
      <NodeDispatcher nodes={scene.nodes} />
    </SceneStack>
  );
  try {
    await settleLoads();
    expect(renderer.scene.findByProps({ name: 'Direct' }).instance.position.toArray()).toEqual(position);
  } finally {
    await renderer.unmount();
  }
});

it('resolves the curve in the scope inherited through a lifted graft', async () => {
  const parser = new TscnParser();
  const host = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://track.tscn" id="Track"]
[sub_resource type="Curve2D" id="Curve"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,10,0)}
point_count = 2
[node name="Host" type="Node2D"]
[node name="Instance" parent="." instance=ExtResource("Track")]
[node name="Group" type="Node2D" parent="Instance"]
y_sort_enabled = true
[node name="Inner" type="Path2D" parent="Instance/Group"]
curve = SubResource("Curve")
y_sort_enabled = true
[node name="Direct" type="PathFollow2D" parent="Instance/Group/Inner"]
progress = 5.0
`);
  const track = parser.parse(`[gd_scene format=3]
[sub_resource type="Curve2D" id="RootCurve"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,10,0)}
point_count = 2
[sub_resource type="Curve2D" id="Curve"]
_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,0,10)}
point_count = 2
[node name="Track" type="Path2D"]
curve = SubResource("RootCurve")
y_sort_enabled = true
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
    expect(renderer.scene.findByProps({ name: 'Direct' }).instance.position.toArray()).toEqual([5, 0, 0]);
  } finally {
    await renderer.unmount();
  }
});
