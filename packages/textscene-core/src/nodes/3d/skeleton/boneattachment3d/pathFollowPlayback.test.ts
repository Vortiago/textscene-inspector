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
  for (const x of [5, 12]) {
    const curve = parseTresFile(`[gd_resource type="Curve3D" format=3]
[resource]
_data = {"points": PackedVector3Array(0,0,0,0,0,0,${x},0,0,0,0,0,0,0,0,20,0,0), "tilts": PackedFloat32Array(0,0)}
point_count = 2
`);
    await ReactThreeTestRenderer.act(async () => fake.resources._resolve('res://path.tres', curve));
    await settleLoads();
    await renderer.advanceFrames(2, 0);
    const positions = ['Follow', 'FromFollow', 'UnderFollow'].map(
      (name) => objectAt(root, name).getWorldPosition(new Vector3()).x
    );
    expect(positions).toEqual([10, 12, 3]);
  }
  await stop();
  await renderer.advanceFrames(1, 0);
  expect(objectAt(root, 'Follow').position.x).toBe(12);
});
