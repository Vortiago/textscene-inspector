import { describe, expect, it, vi } from 'vitest';
import '../r3f/sceneLiveTree.js';
import '../nodes/3d/skeleton/copytransformmodifier3d/index.r3f';
import { readFixture } from '../linter/testing/fixtureCheck';
import { openScene } from './openScene';
import { valueOfSceneValue, variant, type SceneValue } from './variant';
import type { ResourceProvider } from '../resources/ResourceProvider';

const MAIN = 'res://main.tscn';

const RELAYS = `[gd_scene format=3]

[node name="Level" type="Node2D"]

[node name="Relay" type="RemoteTransform2D" parent="."]
position = Vector2(100, 50)
rotation = 0.5
remote_path = NodePath("../Target")

[node name="Target" type="Node2D" parent="."]
position = Vector2(7, 8)

[node name="Cam" type="Camera2D" parent="Target"]
position = Vector2(10, 0)

[node name="Space" type="Node3D" parent="."]

[node name="Relay3D" type="RemoteTransform3D" parent="Space"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)
remote_path = NodePath("../Target3D")

[node name="Target3D" type="Node3D" parent="Space"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 9, 9)
`;

const noFiles: ResourceProvider = { loadResource: async () => null };

const relayScene = () => openScene({ source: RELAYS, provider: noFiles, rootScenePath: MAIN });

function componentsOf(value: SceneValue | null): readonly number[] {
  const read = valueOfSceneValue(value!);
  if (!('value' in read) || !Array.isArray(read.value))
    throw new Error(`expected a vector, got ${read.type}`);
  return read.value as readonly number[];
}

// Each answer is measured in Godot 4.6.3 on this scene from its second frame, once each relay has pushed.
describe('a node a RemoteTransform moves', () => {
  it('answers the position the 2D relay gives it', async () => {
    const target = relayScene().getNode('Target');
    await vi.waitFor(async () => expect(await target.get('position')).toEqual(variant('Vector2(100, 50)')));
  });

  it('answers the position a write to the 2D relay gives it', async () => {
    const scene = relayScene();
    await scene.getNode('Relay').set('position', variant('Vector2(200, 0)'));
    const target = scene.getNode('Target');
    await vi.waitFor(async () => expect(await target.get('position')).toEqual(variant('Vector2(200, 0)')));
  });

  it('answers the rotation the 2D relay gives it', async () => {
    const target = relayScene().getNode('Target');
    await vi.waitFor(async () => expect(await target.get('rotation')).toBe(0.5));
  });

  it('carries its children to the pose the relay gives it', async () => {
    const camera = relayScene().getNode('Target/Cam');
    await vi.waitFor(async () => {
      const [x, y] = componentsOf(await camera.get('global_position'));
      expect(x).toBeCloseTo(108.7758, 4);
      expect(y).toBeCloseTo(54.79425, 4);
    });
  });

  it('answers the transform the 3D relay gives it', async () => {
    const target = relayScene().getNode('Space/Target3D');
    await vi.waitFor(async () =>
      expect(await target.get('transform')).toEqual(
        variant('Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)')
      )
    );
  });
});

it.each([
  ['top-level', 'top_level = true', 'Vector2(30, 7)'],
  ['parent-relative', '', 'Vector2(-70, -13)'],
])('places a %s target at the global position of its 2D relay', async (_, property, local) => {
  const source = `[gd_scene format=3]
[node name="Root" type="Node2D"]
[node name="Parent" type="Node2D" parent="."]
position = Vector2(100, 20)
[node name="Target" type="Node2D" parent="Parent"]
${property}
[node name="Relay" type="RemoteTransform2D" parent="."]
position = Vector2(30, 7)
remote_path = NodePath("../Parent/Target")
`;
  const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
  try {
    const target = scene.getNode('Parent/Target');
    expect(await target.get('position')).toEqual(variant(local));
    expect(await target.get('global_position')).toEqual(variant('Vector2(30, 7)'));
  } finally {
    scene.dispose();
  }
});

const passiveRig = `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Passive" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(6, 0, 0)
[node name="Seat" type="BoneAttachment3D" parent="Passive"]
bone_idx = 0
transform = Transform3D(1,0,0,0,1,0,0,0,1,88,0,0)
`;

const drivenRig = `[node name="Other" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="Driver" type="BoneAttachment3D" parent="Other"]
bone_idx = 0
override_pose = true
transform = Transform3D(1,0,0,0,1,0,0,0,1,3,0,0)
`;

it.each([
  ['alone', ''],
  ['beside a driven rig', drivenRig],
])('reads the seated local transform of a passive bone attachment %s', async (_, other) => {
  const scene = openScene({ source: passiveRig + other, provider: noFiles, rootScenePath: MAIN });
  expect(await scene.getNode('Passive/Seat').get('transform')).toEqual(
    variant('Transform3D(1,0,0,0,1,0,0,0,1,6,0,0)')
  );
  scene.dispose();
});

it('reads an external bone attachment in its parent’s space', async () => {
  const source =
    passiveRig +
    `[node name="Holder" type="Node3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,4,0,0)
[node name="External" type="BoneAttachment3D" parent="Holder"]
use_external_skeleton = true
external_skeleton = NodePath("../../Passive")
bone_idx = 0
`;
  const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
  expect(await scene.getNode('Holder/External').get('transform')).toEqual(
    variant('Transform3D(1,0,0,0,1,0,0,0,1,2,0,0)')
  );
  scene.dispose();
});

it('reads the authored transform of an attachment without a bone', async () => {
  const source = passiveRig.replace('bone_idx = 0', 'bone_name = "missing"');
  const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
  expect(await scene.getNode('Passive/Seat').get('transform')).toEqual(
    variant('Transform3D(1,0,0,0,1,0,0,0,1,88,0,0)')
  );
  scene.dispose();
});

it('reads the transform a relay writes to a seated attachment', async () => {
  const source =
    passiveRig +
    `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,9,0,0)
remote_path = NodePath("../Passive/Seat")
`;
  const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
  expect(await scene.getNode('Passive/Seat').get('transform')).toEqual(
    variant('Transform3D(1,0,0,0,1,0,0,0,1,9,0,0)')
  );
  scene.dispose();
});

it.each([
  ['Forward', '0.75,0.5,0'],
  ['CopyRig/Copied', '0.5,0,0'],
])('reads the transform of %s after skeleton updates on tree entry', async (path, origin) => {
  const source = readFixture('unit-bone-attachment-3d-entry-order.tscn');
  const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
  expect(await scene.getNode(path).get('transform')).toEqual(
    variant(`Transform3D(1,0,0,0,1,0,0,0,1,${origin})`)
  );
  scene.dispose();
});

it('resamples an inherited index after a later instance changes the rest pose', async () => {
  const base = passiveRig.replace('6, 0, 0', '3, 0, 0').replace('bone_idx = 0\n', '') + drivenRig;
  const middle = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="Base"]
[node name="Root" instance=ExtResource("Base")]
[node name="Seat" parent="Passive" index="0"]
bone_idx = 0
`;
  const outer = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://middle.tscn" id="Base"]
[node name="Root" instance=ExtResource("Base")]
[node name="Passive" parent="." index="0"]
bones/0/position = Vector3(17,0,0)
`;
  const files = new Map([
    ['res://base.tscn', base],
    ['res://middle.tscn', middle],
  ]);
  const provider: ResourceProvider = { loadResource: async (path) => files.get(path) ?? null };
  for (const [layer, x] of [
    ['', 3],
    ['bones/0/rest = Transform3D(1,0,0,0,1,0,0,0,1,37,0,0)\nshow_rest_only = true\n', 37],
  ] as const) {
    const scene = openScene({ source: outer + layer, provider, rootScenePath: MAIN });
    await vi.waitFor(async () =>
      expect(await scene.getNode('Passive/Seat').get('transform')).toEqual(
        variant(`Transform3D(1,0,0,0,1,0,0,0,1,${x},0,0)`)
      )
    );
    scene.dispose();
  }
});

it.each([
  ['FromFollow', 5, 5],
  ['Follow/UnderFollow', -5, 0],
] as const)(
  'reads the local and global transform of %s across a PathFollow3D',
  async (path, local, global) => {
    const source = readFixture('unit-bone-attachment-3d-path-follow.tscn');
    const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
    try {
      const seat = scene.getNode(path);
      expect(componentsOf(await seat.get('transform'))[9]).toBe(local);
      expect(componentsOf(await seat.get('global_transform'))[9]).toBe(global);
    } finally {
      scene.dispose();
    }
  }
);

it.each([
  ['FromFollow', [-7, 6, 2], [-7, 6, 2]],
  ['Follow/UnderFollow', [1.5, 2 / 3, 1], [1, 2, 3]],
] as const)('converts a rotated and scaled external seat at %s', async (path, local, global) => {
  const source = readFixture('unit-bone-attachment-3d-path-follow.tscn')
    .replace('rotation_mode = 0', 'rotation_mode = 3\ntransform = Transform3D(2,0,0,0,3,0,0,0,4,88,0,0)')
    .replaceAll('bones/0/name = "tip"', 'bones/0/name = "tip"\nbones/0/position = Vector3(1,2,3)');
  const scene = openScene({ source, provider: noFiles, rootScenePath: MAIN });
  try {
    const seat = scene.getNode(path);
    expect(componentsOf(await seat.get('transform')).slice(9)).toEqual(
      local.map((x) => expect.closeTo(x, 5))
    );
    expect(componentsOf(await seat.get('global_transform')).slice(9)).toEqual(
      global.map((x) => expect.closeTo(x, 5))
    );
  } finally {
    scene.dispose();
  }
});
