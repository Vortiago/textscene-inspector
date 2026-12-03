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
  selectClip,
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

function externalCurve(source: string) {
  return source
    .replace(
      /\[sub_resource type="Curve3D"[\s\S]*?point_count = 2/,
      '[ext_resource type="Curve3D" path="res://path.tres" id="Path"]'
    )
    .replace('curve = SubResource("Curve")', 'curve = ExtResource("Path")');
}

async function placeCurve(
  fake: Awaited<ReturnType<typeof mountWithPlayer>>['fake'],
  x: number,
  y = 0,
  z = 0
) {
  const curve = parseTresFile(`[gd_resource type="Curve3D" format=3]
[resource]
_data = {"points": PackedVector3Array(0,0,0,0,0,0,${x},${y},${z},0,0,0,0,0,0,20,0,0), "tilts": PackedFloat32Array(0,0)}
point_count = 2
`);
  await ReactThreeTestRenderer.act(async () => fake.resources._resolve('res://path.tres', curve));
  await settleLoads();
}

it('keeps the selected transform channels when the external curve loads during a held seek', async () => {
  const { renderer, fake } = await mountWithPlayer(externalCurve(movingFollowers()), 'Track/Player');
  const root = sceneRoot(renderer);
  await play();
  await pauseAt(0.75);
  await renderer.advanceFrames(2, 0);
  for (const x of [5, 12]) {
    await placeCurve(fake, x);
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
  await placeCurve(fake, 17);
  expect(follower.position.x).toBe(17);
  await select(null);
  expect(follower.position.x).toBe(17);
});

type FollowerTrack = 'rotation' | 'scale' | 'position';
const mirrored = '-2,0,0,0,3,0,0,0,4';
const collapsed = '0,0,0,0,1,0,0,0,2';
const shear = '-1,0.5,0,0,2,0,0,0,3';

function keyedFollower(basis: string, track: FollowerTrack) {
  const keys = {
    rotation: '0,1,0,0,0,1,1,1,0,0,0,1',
    scale: '0,1,2,3,4,1,1,2,3,4',
    position: '0,1,12,0,0,1,1,12,0,0',
  };
  return (
    movingFollowers()
      .replace('rotation_mode = 0', `rotation_mode = 0\ntransform = Transform3D(${basis},0,0,0)`)
      .replace('bones/0/name = "tip"', 'bones/0/name = "tip"\nbones/0/position = Vector3(0,1,0)')
      .replace('0,1,2,0,0,1,1,2,0,0', '0,1,0,1,0,1,1,0,1,0')
      .replace('tracks/2/type = "position_3d"', `tracks/2/type = "${track}_3d"`)
      .replace('0,1,7,0,0,1,1,11,0,0', keys[track]) +
    '[node name="Tip" type="Node3D" parent="Follow"]\ntransform = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)\n'
  );
}

it.each([
  { basis: collapsed, scale: [0, 0, 0], y: 0 },
  { basis: mirrored, scale: [-2, -3, -4], y: -3 },
])('keeps native scale $scale when a follower rotation is keyed', async ({ basis, scale, y }) => {
  const source = keyedFollower(basis, 'rotation');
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

function relay(basis: string, position: boolean, rotation: boolean, scale: boolean) {
  return `[node name="Relay" type="RemoteTransform3D" parent="."]
remote_path = NodePath("../Follow")
transform = Transform3D(${basis},12,0,0)
update_position = ${position}
update_rotation = ${rotation}
update_scale = ${scale}
`;
}

const originOnly = relay('1,0,0,0,1,0,0,0,1', true, false, false);
const wholeBasis = relay(shear, false, true, true);

it.each([
  ['position into a mirrored basis', mirrored, originOnly, 'rotation', [12, -3], [12, -3]],
  ['position into a collapsed basis', collapsed, originOnly, 'scale', [12, 0], [12, 3]],
  ['source rotation', mirrored, relay(shear, false, true, false), 'rotation', [5.727607, 2.910428], [5, -3]],
  ['source scale', mirrored, relay(shear, false, false, true), 'rotation', [5, -2.061553], [5, -2.061553]],
  ['sheared basis before rotation', mirrored, wholeBasis, 'rotation', [5.5, 2], [5, -2.061553]],
  [
    'constant identity rotation',
    mirrored,
    relay('1,0.5,0,0,2,0,0,0,3', false, true, true),
    'rotation',
    [5.5, 2],
    [5, 2.061553],
  ],
  ['sheared basis before position', mirrored, wholeBasis, 'position', [5.5, 2], [12.5, 2]],
  ['rank-deficient basis', mirrored, relay('0,0,0,0,2,0,0,0,3', true, true, true), 'scale', [12, 2], [12, 3]],
] as const)(
  'applies a follower relay with %s before a keyed channel',
  async (_, basis, write, track, entry, keyed) => {
    const { renderer } = await mountWithPlayer(keyedFollower(basis, track) + write, 'Track/Player');
    const root = sceneRoot(renderer);
    function check(name: string, expected: readonly number[]) {
      const at = objectAt(root, name).getWorldPosition(new Vector3());
      expect([at.x, at.y]).toEqual(expected.map((x) => expect.closeTo(x, 5)));
    }
    check('Tip', entry);
    await play();
    for (const time of [0.75, 0.25]) {
      await pauseAt(time);
      await renderer.advanceFrames(3, 0);
      check('Tip', keyed);
      check('FromFollow', keyed);
    }
    await stop();
    await renderer.advanceFrames(1, 0);
    check('Tip', entry);
  }
);

it('restores the original shear when a different clip writes only position', async () => {
  const move = keyedFollower(mirrored, 'rotation');
  const translation = `[sub_resource type="Animation" id="Slide"]
resource_name = "slide"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Follow")
tracks/0/keys = PackedFloat32Array(0,1,12,0,0,1,1,12,0,0)
`;
  const source =
    move
      .replace('[sub_resource type="AnimationLibrary"', translation + '[sub_resource type="AnimationLibrary"')
      .replace(
        '&"move": SubResource("Move")',
        '&"move": SubResource("Move"), &"slide": SubResource("Slide")'
      ) + wholeBasis;
  const { renderer } = await mountWithPlayer(source, 'Track/Player');
  const tip = objectAt(sceneRoot(renderer), 'Tip');
  await play();
  await pauseAt(0.75);
  await renderer.advanceFrames(2, 0);
  expect(tip.getWorldPosition(new Vector3()).x).toBeCloseTo(5);
  await selectClip('slide');
  await play();
  await pauseAt(0.25);
  await renderer.advanceFrames(2, 0);
  const at = tip.getWorldPosition(new Vector3());
  expect(at.x).toBeCloseTo(12.5);
  expect(at.y).toBeCloseTo(2);
});

const treeResources = `[sub_resource type="AnimationNodeAnimation" id="MoveNode"]
animation = &"move"
[sub_resource type="AnimationNodeBlendTree" id="TreeRoot"]
nodes/move/node = SubResource("MoveNode")
node_connections = [&"output",0,&"move"]
`;
const treeNode = `[node name="Tree" type="AnimationTree" parent="."]
tree_root = SubResource("TreeRoot")
anim_player = NodePath("../Player")
active = true
`;

function rotationOnly() {
  return externalCurve(keyedFollower('2,0,0,0,3,0,0,0,4', 'rotation'))
    .replace(/^tracks\/[01]\/.*\n/gm, '')
    .replaceAll('tracks/2/', 'tracks/0/')
    .replace('rotation_mode = 0', 'rotation_mode = 3');
}

it.each(['Player', 'Tree'])(
  'keeps a held %s rotation across curve replacement without any bone track',
  async (driver) => {
    const source =
      rotationOnly().replace('[node name="Track"', treeResources + '[node name="Track"') + treeNode;
    const { renderer, fake } = await mountWithPlayer(source, 'Track/' + driver, {
      withTree: driver === 'Tree',
    });
    const follower = objectAt(sceneRoot(renderer), 'Follow');
    await placeCurve(fake, 5);
    await play();
    await pauseAt(0.75);
    await renderer.advanceFrames(2, 0);
    expect(follower.quaternion.w).toBeCloseTo(1);
    await placeCurve(fake, 12, 4, 3);
    await renderer.advanceFrames(2, 0);
    expect(follower.position.toArray()).toEqual([12, 4, 3]);
    expect(follower.scale.toArray()).toEqual([2, 3, 4]);
    expect(follower.quaternion.w).toBeCloseTo(1);
  }
);

function withSlide(source: string) {
  const slide = `[sub_resource type="Animation" id="Slide"]
resource_name = "slide"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("FixedRig")
tracks/0/keys = PackedFloat32Array(0,1,21,0,0,1,1,21,0,0)
`;
  return source
    .replace('[sub_resource type="AnimationLibrary"', slide + '[sub_resource type="AnimationLibrary"')
    .replace('&"move": SubResource("Move")', '&"move": SubResource("Move"), &"slide": SubResource("Slide")');
}

it('releases the follower to the latest file when the next clip drives another object', async () => {
  const wholePosition = `tracks/1/type = "position_3d"
tracks/1/path = NodePath("Follow")
tracks/1/keys = PackedFloat32Array(0,1,7,8,9,1,1,7,8,9)
`;
  const source = withSlide(
    rotationOnly().replace(
      '[sub_resource type="AnimationLibrary"',
      wholePosition + '[sub_resource type="AnimationLibrary"'
    )
  );
  const { renderer, fake } = await mountWithPlayer(source, 'Track/Player');
  const follower = objectAt(sceneRoot(renderer), 'Follow');
  await placeCurve(fake, 5);
  await play();
  await pauseAt(0.75);
  await renderer.advanceFrames(2, 0);
  expect(follower.position.toArray()).toEqual([7, 8, 9]);
  await placeCurve(fake, 12, 4, 3);
  expect(follower.position.toArray()).toEqual([7, 8, 9]);
  await selectClip('slide');
  await play();
  await pauseAt(0.25);
  await renderer.advanceFrames(2, 0);
  expect(objectAt(sceneRoot(renderer), 'FixedRig').position.x).toBe(21);
  expect(follower.position.toArray()).toEqual([12, 4, 3]);
});
it('releases a paused zero-time clip when the next selection drives another object', async () => {
  const source = withSlide(
    externalCurve(movingFollowers())
      .replace(/^tracks\/[01]\/.*\n/gm, '')
      .replaceAll('tracks/2/', 'tracks/0/')
  );
  const { renderer, fake } = await mountWithPlayer(source, 'Track/Player');
  const follower = objectAt(sceneRoot(renderer), 'Follow');
  await placeCurve(fake, 5);
  await play();
  await renderer.advanceFrames(1, 0);
  await pauseAt(0);
  await renderer.advanceFrames(1, 0);
  expect(follower.position.x).toBe(7);
  await selectClip('slide');
  await renderer.advanceFrames(1, 0);
  await placeCurve(fake, 12, 4, 3);
  expect(follower.position.toArray()).toEqual([12, 4, 3]);
});
