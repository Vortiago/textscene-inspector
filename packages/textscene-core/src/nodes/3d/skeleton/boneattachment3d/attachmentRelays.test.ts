import { beforeAll, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import { openScene } from '../../../../scene/openScene';
import { variant } from '../../../../scene/variant';
import {
  mountWithPlayer,
  objectAt,
  sceneRoot,
  pauseAt,
  selectClip,
  play,
  stop,
} from '../../../../r3f/testing/animationPlayback';
import '../../../../r3f/sceneLiveTree';
import { bindMeshesToSkeletons } from '../../skeleton3d/skeletonBindings';
import { liveTreeOfText, runPass } from '../../../../r3f/liveSceneTree.testkit';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import { readFixture } from '../../../../linter/testing/fixtureCheck';

/** `get` loads its property code on first use: a cold import on a loaded runner outlasts `waitFor`. */
beforeAll(() =>
  Promise.all([
    import('../../../../scene/propertyAccess'),
    import('../../../../godot/classdb/propertyMethod'),
    import('../../../../scene/nodeMethods'),
  ])
);

const mixed = `[gd_scene format=3]
[sub_resource type="BoxMesh" id="Box"]
[sub_resource type="RibbonTrailMesh" id="Ribbon"]
shape = 0

[node name="Root" type="Node3D"]
[node name="A" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="Source" type="BoneAttachment3D" parent="A"]
bone_idx = 0
override_pose = true
transform = Transform3D(1,0,0,0,1,0,0,0,1,3,0,0)
[node name="Seat" type="BoneAttachment3D" parent="A"]
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="A/Seat"]
remote_path = NodePath("../../../Holder")
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)
[node name="B" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(4,0,0)
bones/1/name = "b1"
bones/2/name = "b2"
bones/3/name = "b3"
bones/4/name = "b4"
bones/5/name = "b5"
[node name="Holder" type="Node3D" parent="."]
[node name="Stand" type="MeshInstance3D" parent="Holder"]
mesh = SubResource("Box")
[node name="Driver" type="BoneAttachment3D" parent="Holder"]
use_external_skeleton = true
external_skeleton = NodePath("../../B")
transform = Transform3D(1,0,0,0,1,0,0,0,1,2,0,0)
bone_idx = 0
override_pose = true
[node name="Tip" type="BoneAttachment3D" parent="B"]
bone_idx = 0

[node name="Ribbon" type="MeshInstance3D" parent="."]
mesh = SubResource("Ribbon")
skeleton = NodePath("../B")
`;

it('draws a rider-carried relay target, its external driver, skin and sibling rider at their settled poses', async () => {
  const { renderer } = await mountWithPlayer(mixed, 'Root');
  const root = sceneRoot(renderer);
  for (const [name, x] of [
    ['Holder', 4],
    ['Stand', 4],
    ['Driver', 6],
    ['Tip', 6],
  ] as const) {
    expect(objectAt(root, name).getWorldPosition(new THREE.Vector3()).x).toBe(x);
  }
  const tree = liveTreeOfText(mixed);
  expect(runPass(bindMeshesToSkeletons, tree).get('Root/Ribbon')!.matrices[0]!.origin.x).toBe(6);
  const scene = openScene({
    source: mixed,
    provider: { loadResource: async () => null },
    rootScenePath: 'res://main.tscn',
  });
  const holder = scene.getNode('Holder');
  await vi.waitFor(async () =>
    expect(await holder.get('transform')).toEqual(variant('Transform3D(1,0,0,0,1,0,0,0,1,4,0,0)'))
  );
});

it('reports the same driven rider transform with or without an unrelated mixed relay branch', async () => {
  const own =
    mixed.slice(0, mixed.indexOf('[node name="Relay"')) +
    'transform = Transform3D(1,0,0,0,1,0,0,0,1,99,0,0)\n';
  const other = mixed
    .slice(mixed.indexOf('[node name="A"'), mixed.indexOf('[node name="Ribbon"'))
    .replaceAll('"A"', '"Extra"')
    .replaceAll('"A/', '"Extra/');
  const passiveSibling = `[node name="Passive" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(6,0,0)
[node name="Unrelated" type="BoneAttachment3D" parent="Passive"]
bone_idx = 0
transform = Transform3D(1,0,0,0,1,0,0,0,1,88,0,0)
`;
  for (const source of [own + passiveSibling, own + passiveSibling + other]) {
    const scene = openScene({
      source,
      provider: { loadResource: async () => null },
      rootScenePath: 'res://main.tscn',
    });
    await vi.waitFor(async () =>
      expect(await scene.getNode('A/Seat').get('transform')).toEqual(
        variant('Transform3D(1,0,0,0,1,0,0,0,1,3,0,0)')
      )
    );
    expect(await scene.getNode('Passive/Unrelated').get('transform')).toEqual(
      variant('Transform3D(1,0,0,0,1,0,0,0,1,6,0,0)')
    );
  }
});

const passive = mixed.replace(
  /\[node name="Source"[\s\S]*?(?=\[node name="Seat")/,
  'bones/0/position = Vector3(3,0,0)\n'
);

const clip = `[sub_resource type="Animation" id="Move"]
resource_name = "move"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("A:b0")
tracks/0/keys = PackedFloat32Array(0,1,7,0,0,1,1,7,0,0)
tracks/1/type = "position_3d"
tracks/1/path = NodePath("Holder/Stand")
tracks/1/keys = PackedFloat32Array(0,1,5,0,0,1,1,5,0,0)
tracks/2/type = "position_3d"
tracks/2/path = NodePath("A/Seat/Lag")
tracks/2/keys = PackedFloat32Array(0,1,5,0,0,1,1,5,0,0)
[sub_resource type="AnimationLibrary" id="Library"]
_data = {&"move": SubResource("Move")}
`;
const player = `[node name="Player" type="AnimationPlayer" parent="."]
libraries = {&"": SubResource("Library")}
`;

it.each(['held', 'playing'])(
  'transports a passive rider’s relay into a holder, skin and rider while %s',
  async (mode) => {
    const lagging = `[node name="Lag" type="MeshInstance3D" parent="A/Seat"]
mesh = SubResource("Box")
`;
    const scene =
      passive
        .replace('[node name="Relay"', lagging + '[node name="Relay"')
        .replace('[node name="Root"', clip + '[node name="Root"') + player;
    const { renderer } = await mountWithPlayer(scene, 'Root/Player');
    const root = sceneRoot(renderer);
    const mesh = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh'));
    const positions = () => [
      ...['Seat', 'Holder', 'Stand', 'Driver', 'Tip'].map(
        (name) => objectAt(root, name).getWorldPosition(new THREE.Vector3()).x
      ),
      mesh.skeleton.boneMatrices![12],
    ];
    expect(positions()).toEqual([3, 4, 4, 6, 6, 6]);
    await play();
    if (mode === 'held') await pauseAt(0.1);
    await renderer.advanceFrames(1, 0.01);
    const lag = objectAt(root, 'Lag');
    expect(lag.position.x).toBeCloseTo(5);
    expect(lag.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(8);
    await renderer.advanceFrames(1, 0.01);
    expect(positions()).toEqual([7, 8, 13, 10, 10, 10]);
    expect(lag.position.x).toBeCloseTo(5);
    expect(lag.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(12);
    await stop();
    expect(lag.position.x).toBe(5);
    await renderer.advanceFrames(1, 0);
    expect(lag.position.x).toBe(0);
    expect(lag.getWorldPosition(new THREE.Vector3()).x).toBe(3);
    expect(positions()).toEqual([3, 4, 4, 6, 6, 6]);
  }
);

const holderTracks = `tracks/1/type = "position_3d"
tracks/1/path = NodePath("Holder")
tracks/1/keys = PackedFloat32Array(0,1,5,0,0,1,1,5,0,0)
tracks/2/type = "rotation_3d"
tracks/2/path = NodePath("Holder")
tracks/2/keys = PackedFloat32Array(0,1,0,0,0.70710678,0.70710678,1,1,0,0,0.70710678,0.70710678)
tracks/3/type = "scale_3d"
tracks/3/path = NodePath("Holder")
tracks/3/keys = PackedFloat32Array(0,1,2,3,4,1,1,2,3,4)
`;

function sceneWithMaskedRelay(flags: string[], tracks = holderTracks) {
  const transformClip = clip.replace(
    /tracks\/1\/type[\s\S]*?(?=\[sub_resource type="AnimationLibrary")/,
    tracks
  );
  return (
    passive
      .replace(
        'remote_path =',
        flags.map((part) => 'update_' + part + ' = false\n').join('') + 'remote_path ='
      )
      .replace('[node name="Root"', transformClip + '[node name="Root"') + player
  );
}

it.each([
  { keep: ['position'], position: 5, scale: [1, 1, 1], angle: 0, tip: [7, 0] },
  { keep: ['rotation'], position: 8, scale: [1, 1, 1], angle: Math.PI / 2, tip: [8, 2] },
  { keep: ['scale'], position: 8, scale: [2, 3, 4], angle: 0, tip: [12, 0] },
  { keep: ['position', 'rotation', 'scale'], position: 5, scale: [2, 3, 4], angle: Math.PI / 2, tip: [5, 4] },
])(
  'composes the selected mixer’s $keep with a partial relay for the target, skin and rider',
  async ({ keep, position, scale, angle, tip }) => {
    const { renderer } = await mountWithPlayer(sceneWithMaskedRelay(keep), 'Root/Player');
    const root = sceneRoot(renderer);
    const holder = objectAt(root, 'Holder');
    const rider = objectAt(root, 'Tip');
    const mesh = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh'));
    const fileX = holder.position.x;
    await play();
    for (const mode of ['moving', 'held']) {
      if (mode === 'held') await pauseAt(0.15);
      for (let i = 0; i < 4; i++) await renderer.advanceFrames(1, 0.01);
      expect(holder.position.x).toBeCloseTo(position);
      expect(holder.rotation.z).toBeCloseTo(angle);
      for (const [axis, value] of scale.entries()) expect(holder.scale.getComponent(axis)).toBeCloseTo(value);
      for (const [i, expected] of tip.entries()) {
        expect(rider.position.getComponent(i)).toBeCloseTo(expected);
        expect(mesh.skeleton.boneMatrices![12 + i]).toBeCloseTo(expected);
      }
    }
    await stop();
    await renderer.advanceFrames(1, 0);
    expect(holder.position.x).toBe(fileX);
    expect(rider.position.x).toBe(fileX + 2);
  }
);

it('retains a collapsed animated axis while the relay moves its origin', async () => {
  const tracks = holderTracks.replaceAll('2,3,4', '0,3,4');
  const { renderer } = await mountWithPlayer(
    sceneWithMaskedRelay(['rotation', 'scale'], tracks),
    'Root/Player'
  );
  const root = sceneRoot(renderer);
  const holder = objectAt(root, 'Holder');
  await play();
  await pauseAt(0.2);
  for (let i = 0; i < 4; i++) await renderer.advanceFrames(1, 0.01);
  holder.updateWorldMatrix(true, false);
  expect(holder.matrixWorld.elements[0]).toBeCloseTo(0);
  expect(holder.matrixWorld.elements[4]).toBeCloseTo(-3);
  expect(holder.scale.x).toBe(0);
  expect(objectAt(root, 'Tip').position.x).toBeCloseTo(8);
});

it('releases the shared local to a newly selected position track, then restores its file pose on stop', async () => {
  const second = `[sub_resource type="Animation" id="Other"]
resource_name = "other"
length = 1.0
tracks/0/type = "position_3d"
tracks/0/path = NodePath("Holder")
tracks/0/keys = PackedFloat32Array(0,1,11,0,0,1,1,11,0,0)
`;
  const scene = sceneWithMaskedRelay(['rotation'])
    .replace('[sub_resource type="AnimationLibrary"', second + '[sub_resource type="AnimationLibrary"')
    .replace('&"move": SubResource("Move")', '&"move": SubResource("Move"), &"other": SubResource("Other")');
  const { renderer } = await mountWithPlayer(scene, 'Root/Player');
  const holder = objectAt(sceneRoot(renderer), 'Holder');
  await play();
  for (let i = 0; i < 3; i++) await renderer.advanceFrames(1, 0.03);
  expect(holder.position.x).toBe(8);
  await selectClip('other');
  await renderer.advanceFrames(1, 0.02);
  await pauseAt(0.4);
  for (let i = 0; i < 3; i++) await renderer.advanceFrames(1, 0.01);
  expect(holder.position.x).toBe(11);
  await stop();
  await renderer.advanceFrames(1, 0);
  expect(holder.position.x).toBe(4);
});

it('keeps the same cubic and overlapping position tracks as an uncoupled sibling at a held endpoint and on a return pass', async () => {
  const tracks = (name: string, i: number) => `tracks/${i}/type = "position_3d"
tracks/${i}/path = NodePath("${name}")
tracks/${i}/interp = 2
tracks/${i}/keys = PackedFloat32Array(0,1,1,0,0,0.6,1,12,0,0,1,1,2,0,0)
tracks/${i + 1}/type = "position_3d"
tracks/${i + 1}/path = NodePath("${name}")
tracks/${i + 1}/keys = PackedFloat32Array(0,1,3,0,0,1,1,9,0,0)
`;
  const scene =
    sceneWithMaskedRelay(['position'], tracks('Holder', 1) + tracks('Twin', 3)).replace(
      'length = 1.0',
      'length = 1.0\nloop_mode = 2'
    ) + '[node name="Twin" type="Node3D" parent="."]';
  const { renderer } = await mountWithPlayer(scene, 'Root/Player');
  const root = sceneRoot(renderer);
  const holder = objectAt(root, 'Holder');
  const twin = objectAt(root, 'Twin');
  await play();
  for (const delta of [0.88, 0.04, 0.19, 0.1]) {
    await renderer.advanceFrames(1, delta);
    expect(holder.position.x).toBeCloseTo(twin.position.x);
  }
  await pauseAt(0.96);
  for (let i = 0; i < 3; i++) await renderer.advanceFrames(1, 0.01);
  expect(holder.position.x).toBeCloseTo(twin.position.x);
  expect(objectAt(root, 'Tip').position.x).toBeCloseTo(twin.position.x + 2);
});

function relayChain(target: string, offsets: number[]) {
  return offsets
    .map(
      (offset, i) =>
        `[node name="H${i}" type="Node3D" parent="."]
[node name="R" type="RemoteTransform3D" parent="H${i}"]
remote_path = NodePath("../../${i + 1 === offsets.length ? target : 'H' + (i + 1)}")
transform = Transform3D(1,0,0,0,1,0,0,0,1,${offset},0,0)
`
    )
    .join('');
}

it.each([
  { offsets: [2], x: 4 },
  { offsets: [2, 0], x: 2 },
])('keeps the final rider or relay setter with offsets $offsets', ({ offsets, x }) => {
  const rig = (name: string) => `[node name="${name}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
`;
  const attachment = (name: string, parent: string) =>
    `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]\nbone_idx = 0\n`;
  const scene =
    mixed.slice(0, mixed.indexOf('[node name="B"')).replace('../../../Holder', '../../../B/Tip') +
    rig('B') +
    attachment('Driver', 'B') +
    'override_pose = true\n' +
    attachment('Tip', 'B') +
    rig('C') +
    attachment('DriveC', 'B/Tip') +
    'override_pose = true\nuse_external_skeleton = true\nexternal_skeleton = NodePath("../../../C")\n' +
    attachment('Receiver', 'C') +
    relayChain('B/Driver', offsets);
  const placed = runPass(liveNodePatches, liveTreeOfText(scene));
  for (const path of ['Root/B/Tip', 'Root/C/Receiver'])
    expect(placed.get(path)?.transform).toMatchObject({ origin: { x } });
  expect(placed.get('Root/B/Driver')?.transform).toMatchObject({ origin: { x: 2 } });
});

it('samples a driven modifier before the last relay reaches its reference node', () => {
  const scene =
    `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
override_pose = true
[node name="Tip" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
[node name="Copy" type="CopyTransformModifier3D" parent="Rig"]
influence = 0.5
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../Target")
settings/0/copy = 1
settings/0/axes = 7
settings/0/relative = false
[node name="Target" type="Node3D" parent="."]
` + relayChain('Target', [3, 0, 0, 0, 0]);
  const placed = runPass(liveNodePatches, liveTreeOfText(scene));
  expect(placed.get('Root/Target')?.transform).toMatchObject({ origin: { x: 3 } });
  expect(placed.get('Root/Rig/Tip')?.transform).toMatchObject({ origin: { x: 0 } });
});

it('preserves a disjoint relay cycle’s placed and drawn phases beside a driven rig', async () => {
  const cycle = readFixture('unit-remote-transform-3d-cycle.tscn');
  const together =
    cycle +
    mixed
      .slice(mixed.indexOf('[node name="A"'), mixed.indexOf('[node name="Ribbon"'))
      .replace('mesh = SubResource("Box")', '');
  const before = runPass(liveNodePatches, liveTreeOfText(cycle));
  const after = runPass(liveNodePatches, liveTreeOfText(together));
  for (const [path, patch] of before) expect(after.get(path)).toEqual(patch);
  const boxTransform = async (scene: string) => {
    const { renderer } = await mountWithPlayer(scene, 'Root');
    const box = objectAt(sceneRoot(renderer), 'Box');
    box.updateWorldMatrix(true, false);
    return box.matrixWorld.elements;
  };
  expect(await boxTransform(together)).toEqual(await boxTransform(cycle));
});

it('bends the middle bone before a delayed pole relay settles on the opposite side', () => {
  const scene =
    `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "upper"
bones/1/name = "middle"
bones/1/parent = 0
bones/1/rest = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)
bones/1/position = Vector3(0,1,0)
bones/2/name = "end"
bones/2/parent = 1
bones/2/rest = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)
bones/2/position = Vector3(0,1,0)
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
bone_idx = 0
override_pose = true
[node name="Elbow" type="BoneAttachment3D" parent="Rig"]
bone_idx = 1
[node name="IK" type="TwoBoneIK3D" parent="Rig"]
setting_count = 1
settings/0/root_bone_name = "upper"
settings/0/middle_bone_name = "middle"
settings/0/end_bone_name = "end"
settings/0/target_node = NodePath("../../Target")
settings/0/pole_node = NodePath("../../Pole")
[node name="Target" type="Node3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,0,1,0)
[node name="Pole" type="Node3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,-1,0,0)
` + relayChain('Pole', [3, 0, 0, 0, -1]);
  const placed = runPass(liveNodePatches, liveTreeOfText(scene));
  expect(placed.get('Root/Pole')?.transform).toMatchObject({ origin: { x: 2 } });
  expect(placed.get('Root/Rig/Elbow')?.transform).toMatchObject({
    origin: { x: expect.closeTo(-Math.sqrt(3) / 2), y: expect.closeTo(0.5) },
  });
});
