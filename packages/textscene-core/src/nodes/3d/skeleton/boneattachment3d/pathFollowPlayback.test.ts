import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseTresFile } from '../../../../parser/parsedResource';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import {
  mountWithPlayer,
  objectAt,
  pauseAt,
  play,
  sceneRoot,
  select,
  stop,
  PLAYER_BODY,
} from '../../../../r3f/testing/animationPlayback';

function movingFollowers() {
  const tracks = [
    ['Follow/Rig:tip', 2, 2],
    ['FixedRig:tip', 3, 3],
    ['Follow', 7, 11],
  ] as const;
  const clip = `[sub_resource type="Animation" id="Move"]
resource_name = "move"
length = 1.0
${tracks
  .map(
    ([path, from, to], i) => `tracks/${i}/type = "position_3d"
tracks/${i}/path = NodePath("${path}")
tracks/${i}/keys = PackedFloat32Array(0,1,${from},0,0,1,1,${to},0,0)`
  )
  .join('\n')}
[sub_resource type="AnimationLibrary" id="Lib"]
_data = {&"move": SubResource("Move")}
`;
  const fixture = readFixture('unit-bone-attachment-3d-path-follow.tscn');
  return (
    fixture.replace('[node name="Track"', clip + '[node name="Track"') +
    `[node name="Player" type="AnimationPlayer" parent="."]
${PLAYER_BODY}
`
  );
}

it('seats both ends of an external binding after a selected clip moves their follower', async () => {
  const scene = movingFollowers();
  const { renderer } = await mountWithPlayer(scene, 'Track/Player');
  const root = sceneRoot(renderer);
  const read = () =>
    ['Follow', 'FromFollow', 'UnderFollow'].map((name) => {
      const node = objectAt(root, name);
      return [node.position.x, node.getWorldPosition(new Vector3()).x];
    });
  expect(read()).toEqual([
    [5, 5],
    [5, 5],
    [-5, 0],
  ]);
  await play();
  for (const [time, x] of [
    [0.75, 10],
    [0.25, 8],
  ] as const) {
    await pauseAt(time);
    await renderer.advanceFrames(2, 0);
    expect(read()).toEqual([
      [x, x],
      [x + 2, x + 2],
      [3 - x, 3],
    ]);
  }
  await stop();
  await renderer.advanceFrames(1, 0);
  expect(read()).toEqual([
    [5, 5],
    [5, 5],
    [-5, 0],
  ]);
});

it('keeps the selected transform channels when the external curve loads during a held seek', async () => {
  const source = movingFollowers()
    .replace(
      /\[sub_resource type="Curve3D"[\s\S]*?point_count = 2/,
      '[ext_resource type="Curve3D" path="res://path.tres" id="Path"]'
    )
    .replace('curve = SubResource("Curve")', 'curve = ExtResource("Path")');
  const { renderer, fake } = await mountWithPlayer(source, 'Track/Player');
  const root = sceneRoot(renderer);
  await play();
  await pauseAt(0.75);
  await renderer.advanceFrames(2, 0);
  async function placeCurve(x: number) {
    const curve = parseTresFile(`[gd_resource type="Curve3D" format=3]
[resource]
_data = {"points": PackedVector3Array(0,0,0,0,0,0,${x},0,0,0,0,0,0,0,0,20,0,0), "tilts": PackedFloat32Array(0,0)}
point_count = 2
`);
    await ReactThreeTestRenderer.act(async () => fake.resources._resolve('res://path.tres', curve));
    await settleLoads();
  }
  for (const x of [5, 12]) {
    await placeCurve(x);
    await renderer.advanceFrames(2, 0);
    const positions = ['Follow', 'FromFollow', 'UnderFollow'].map(
      (name) => objectAt(root, name).getWorldPosition(new Vector3()).x
    );
    expect(positions).toEqual([10, 12, 3]);
  }
  await stop();
  await renderer.advanceFrames(1, 0);
  const follower = objectAt(root, 'Follow');
  expect(follower.position.x).toBe(12);
  await placeCurve(17);
  expect(follower.position.x).toBe(17);
  await select(null);
  expect(follower.position.x).toBe(17);
});

it.each([
  { basis: '0,0,0,0,1,0,0,0,2', scale: [0, 0, 0], y: 0 },
  { basis: '-2,0,0,0,3,0,0,0,4', scale: [-2, -3, -4], y: -3 },
])('keeps native scale $scale when a follower rotation is keyed', async ({ basis, scale, y }) => {
  const source =
    movingFollowers()
      .replace('rotation_mode = 0', `rotation_mode = 0\ntransform = Transform3D(${basis},0,0,0)`)
      .replace('bones/0/name = "tip"', 'bones/0/name = "tip"\nbones/0/position = Vector3(0,1,0)')
      .replace('0,1,2,0,0,1,1,2,0,0', '0,1,0,1,0,1,1,0,1,0')
      .replace('tracks/2/type = "position_3d"', 'tracks/2/type = "rotation_3d"')
      .replace('0,1,7,0,0,1,1,11,0,0', '0,1,0,0,0,1,1,1,0,0,0,1') +
    '[node name="Tip" type="Node3D" parent="Follow"]\ntransform = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)\n';
  const { renderer } = await mountWithPlayer(source, 'Track/Player');
  const root = sceneRoot(renderer);
  function check() {
    expect(objectAt(root, 'Follow').scale.toArray()).toEqual(scale);
    for (const name of ['Tip', 'FromFollow']) {
      const at = objectAt(root, name).getWorldPosition(new Vector3());
      expect(at.x).toBeCloseTo(5);
      expect(at.y).toBeCloseTo(y);
    }
  }
  check();
  await play();
  for (const time of [0.75, 0.25]) {
    await pauseAt(time);
    await renderer.advanceFrames(2, 0);
    check();
  }
  await stop();
  await renderer.advanceFrames(1, 0);
  check();
});

it('delivers the transform notification of an external rider moved by the clip', async () => {
  const source =
    movingFollowers() +
    `[node name="Relay" type="RemoteTransform3D" parent="FromFollow"]
remote_path = NodePath("../../Marker")
[node name="Marker" type="Node3D" parent="."]
`;
  const { renderer } = await mountWithPlayer(source, 'Track/Player');
  const root = sceneRoot(renderer);
  const marker = objectAt(root, 'Marker');
  expect(marker.position.x).toBe(5);
  await play();
  for (const [time, x] of [
    [0.75, 12],
    [0.25, 10],
  ] as const) {
    await pauseAt(time);
    await renderer.advanceFrames(4, 0);
    expect(marker.position.x).toBe(x);
  }
});

it('sets a top_level relay target under a follower in world space', async () => {
  const source =
    movingFollowers().replace(
      '[node name="Rig" type="Skeleton3D" parent="Follow"]',
      '[node name="Rig" type="Skeleton3D" parent="Follow"]\ntop_level = true'
    ) +
    `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,12,0,0)
remote_path = NodePath("../Follow/Rig")
[node name="Marker" type="BoneAttachment3D" parent="Follow/Rig"]
bone_idx = 0
`;
  const { renderer } = await mountWithPlayer(source, 'Track/Player');
  const root = sceneRoot(renderer);
  const marker = objectAt(root, 'Marker');
  expect(marker.getWorldPosition(new Vector3()).x).toBe(12);
  await play();
  await pauseAt(0.75);
  await renderer.advanceFrames(4, 0);
  expect(marker.getWorldPosition(new Vector3()).x).toBe(14);
});

it('keeps a collapsed follower basis when a relay writes only the origin', async () => {
  const source =
    movingFollowers().replace(
      'rotation_mode = 0',
      'rotation_mode = 0\ntransform = Transform3D(0,0,0,0,1,0,0,0,2,0,0,0)'
    ) +
    `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,12,0,0)
remote_path = NodePath("../Follow")
update_rotation = false
update_scale = false
[node name="Tip" type="Node3D" parent="Follow"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)
`;
  const { renderer } = await mountWithPlayer(source, 'Track/Player');
  const root = sceneRoot(renderer);
  expect(objectAt(root, 'Follow').scale.toArray()).toEqual([0, 0, 0]);
  expect(objectAt(root, 'Tip').getWorldPosition(new Vector3()).toArray()).toEqual([12, 0, 0]);
});
