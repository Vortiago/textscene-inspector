import { animatedPose } from '../../testing/animatedPose.testkit';
import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { liveTreeOfText, runPass, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { NO_PATCHES } from '../../../../r3f/nodePatch';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { posedSkeletonOf } from '../../skeleton3d/skeletonBindings';
import { playbackFrames, attachmentClips } from './attachmentPlayback';
import { ModifierPlayback } from '../../skeleton3d/skeletonPose';
import type { BoneSample } from '../../skeleton3d/poseSample';
import { seatBoneAttachments } from './boneAttachmentSeats';
import '../copytransformmodifier3d/index.r3f';
import '../physicalbonesimulator3d/index';
import '../physicalbonesimulator3d/index.r3f';

function driver(name: string, parent: string, bone: number, x: number) {
  return `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]
bone_idx = ${bone}
override_pose = true
transform = Transform3D(1,0,0,0,1,0,0,0,1,${x},0,0)
`;
}

function follower(name: string, bone: number) {
  return `[node name="${name}" type="BoneAttachment3D" parent="Rig"]
bone_idx = ${bone}
`;
}

function fromRider(bone: number) {
  return (
    follower(`Seat${bone}`, bone) +
    driver('Next', `Rig/Seat${bone}`, bone + 1, 1) +
    'use_external_skeleton = true\nexternal_skeleton = NodePath("../..")\n'
  );
}

function copyRider(bone: number) {
  return (
    follower(`Seat${bone}`, bone) +
    `[node name="Copy${bone}" type="CopyTransformModifier3D" parent="Rig"]
setting_count = 1
settings/0/apply_bone_name = "b${bone + 1}"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../Seat${bone}")
settings/0/copy = 1
settings/0/axes = 7
settings/0/relative = false
`
  );
}

function rigWith(count: number) {
  return (
    '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n[node name="Rig" type="Skeleton3D" parent="."]\n' +
    Array.from({ length: count }, (_, i) => `bones/${i}/name = "b${i}"\n`).join('')
  );
}

describe('skeleton updates after the entry flush', () => {
  it.each([3, 9])('settles a reverse chain of %i independent driven bones', (count) => {
    const chain = Array.from({ length: count - 1 }, (_, i) => fromRider(i))
      .reverse()
      .join('');
    const tree = liveTreeOfText(rigWith(count) + chain + driver('Driver', 'Rig', 0, 3));
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    expect(Array.from({ length: count }, (_, i) => poses.globalPose(i).origin.x)).toEqual(
      Array.from({ length: count }, (_, i) => i + 3)
    );
  });

  it.each([4, 8])('samples %i modifier targets only at the paused skeleton updates', (count) => {
    const copies = Array.from({ length: count - 1 }, (_, i) => copyRider(i)).join('');
    const tree = liveTreeOfText(rigWith(count) + copies + driver('Driver', 'Rig', 0, 3));
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    expect(Array.from({ length: count }, (_, i) => poses.globalPose(i).origin.x)).toEqual([
      3,
      3,
      ...Array(count - 2).fill(0),
    ]);
  });

  it.each([true, false])(
    'keeps a held sample when a named skin binds, with the automatic skin read first=%s',
    (automaticFirst) => {
      const copies = [0, 1, 2].map(copyRider).join('');
      const tree = liveTreeOfText(rigWith(4) + copies + driver('Driver', 'Rig', 0, 3));
      const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
      const plan = playbackFrames(tree, treeSnapshot(tree), new Set(['Root/Rig']));
      const play = () => {
        const clip = attachmentClips({
          name: 'move',
          sample(_t, out) {
            out.set('Root/Rig', animatedPose('b0', { position: { x: 3, y: 0, z: 0 } }));
          },
        })(plan);
        return (time: number) => {
          const out = new Map<string, BoneSample>();
          clip.sample(time, out, false, { delta: 0.1, restarts: false });
          return out.get('Root/Rig')!;
        };
      };
      const sample = play();
      const first = sample(0);
      expect(poses.skin.matricesUnder(first).map((t) => t.origin.x)).toEqual([3, 3, 3, 0]);
      expect(poses.globalPoseUnder(3, first).origin.x).toBe(0);
      const held = sample(0.1);
      if (automaticFirst) expect(poses.skin.matricesUnder(held).map((t) => t.origin.x)).toEqual([3, 3, 3, 3]);
      else expect(poses.globalPoseUnder(3, held).origin.x).toBe(3);
      const named = poses.skin.withSkin([{ name: 'b3', bone: -1, pose: identityTransform3D() }]);
      expect(named.matrices[0]!.origin.x).toBe(0);
      expect(poses.globalPose(3).origin.x).toBe(0);
      expect(named.matricesUnder(held)[0]!.origin.x).toBe(3);
      expect(poses.skin.matricesUnder(held)[3]!.origin.x).toBe(3);
      expect(poses.skin.matricesUnder(null).map((t) => t.origin.x)).toEqual([3, 3, 0, 0]);
      expect(poses.skin.matricesUnder(play()(0)).map((t) => t.origin.x)).toEqual([3, 3, 3, 0]);
    }
  );

  it('reads the reference rider on a second skeleton from its live seat', () => {
    const other = `[node name="Other" type="Skeleton3D" parent="."]
bones/0/name = "other"
bones/0/position = Vector3(4,0,0)
[node name="Seat" type="BoneAttachment3D" parent="Other"]
bone_idx = 0
`;
    const copy = copyRider(0).replace('../Seat0', '../../Other/Seat');
    const tree = liveTreeOfText(rigWith(2) + driver('Driver', 'Rig', 0, 3) + copy + other);
    expect(posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES).globalPose(1).origin.x).toBe(4);
  });

  const constantDriver = fromRider(0).replace('bone_idx = 1', 'bone_idx = 0').replace(',1,0,0)', ',0,0,0)');
  it('advances the paused modifier chain when an equal nested write schedules another update', () => {
    const scene =
      rigWith(4) +
      constantDriver +
      [0, 1, 2].map(copyRider).join('').replace(follower('Seat0', 0), '') +
      driver('Driver', 'Rig', 0, 3);
    const tree = liveTreeOfText(scene);
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    expect([0, 1, 2, 3].map((i) => poses.globalPose(i).origin.x)).toEqual([3, 3, 3, 3]);
  });

  it('lets fractional feedback converge while an equal nested driver keeps the rig dirty', () => {
    const copy = copyRider(1)
      .replace('NodePath("../Seat1")', 'NodePath("../Seat1/Offset")\nsettings/0/amount = 0.5')
      .replace('apply_bone_name = "b2"', 'apply_bone_name = "b1"');
    const target =
      '[node name="Offset" type="Node3D" parent="Rig/Seat1"]\ntransform = Transform3D(1,0,0,0,1,0,0,0,1,2,0,0)\n';
    const tree = liveTreeOfText(rigWith(2) + constantDriver + copy + target + driver('Driver', 'Rig', 0, 3));
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    expect(poses.globalPose(1).origin.x).toBe(2);
  });

  it('captures the last drawn self-driven pose alongside a settled sibling', () => {
    const scene =
      rigWith(4) +
      fromRider(0).replace('bone_idx = 1', 'bone_idx = 0') +
      fromRider(2) +
      fromRider(1) +
      driver('Driver', 'Rig', 1, 3);
    const tree = liveTreeOfText(scene);
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    // At frame_post_draw 923, Godot has made an additional persistent write (981).
    expect([0, 1, 2, 3].map((i) => poses.globalPose(i).origin.x)).toEqual([980, 3, 4, 5]);
    expect(poses.skin.matrices[0]!.origin.x).toBe(980);
    expect(runPass(seatBoneAttachments, tree).get('Root/Rig/Seat0')!.localUnder(null).origin.x).toBe(980);
  });

  // skeleton_3d.cpp:274-285, 1152-1164: the skeleton's own simulator already holds the restore open.
  it.each(['true', 'false'])('keeps the self-driven pose beside a simulator with active = %s', (active) => {
    const simulator = `[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Rig"]\nactive = ${active}\n`;
    const scene =
      rigWith(4) +
      fromRider(0).replace('bone_idx = 1', 'bone_idx = 0') +
      fromRider(2) +
      fromRider(1) +
      driver('Driver', 'Rig', 1, 3) +
      simulator;
    const tree = liveTreeOfText(scene);
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    expect([0, 1, 2, 3].map((i) => poses.globalPose(i).origin.x)).toEqual([980, 3, 4, 5]);
  });

  const simulator = '[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Rig"]\n';
  const inactiveCopy = `[node name="Copy" type="CopyTransformModifier3D" parent="Rig"]
active = false
setting_count = 1
settings/0/apply_bone_name = "b1"
settings/0/reference_bone_name = "b0"
settings/0/copy = 1
settings/0/axes = 7
`;
  it.each([
    ['no modifier', '', [982, 984, 986]],
    ['an active simulator', simulator, [982, 984, 986]],
    ['an inactive simulator', simulator + 'active = false\n', [982, 984, 986]],
    [
      "the skeleton's own simulator",
      '[node name="Hip" type="PhysicalBone3D" parent="Rig"]\n',
      [982, 984, 986],
    ],
    ['an inactive pose writer', inactiveCopy, [982, 983, 984]],
  ])('keeps a playing self-driven write for the next frame beside %s', (_, modifier, frames) => {
    const tree = liveTreeOfText(rigWith(2) + fromRider(0).replace('bone_idx = 1', 'bone_idx = 0') + modifier);
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    const plan = playbackFrames(tree, treeSnapshot(tree), new Set(['Root/Rig']));
    const clip = attachmentClips({
      name: 'move',
      sample(_t, out) {
        out.set('Root/Rig', animatedPose('b1', { position: { x: 0, y: 1, z: 0 } }));
      },
    })(plan);
    const played = [0.1, 0.2, 0.3].map((time) => {
      const out = new Map<string, BoneSample>();
      clip.sample(time, out, false, { delta: 0.1, restarts: false });
      return poses.globalPoseUnder(0, out.get('Root/Rig')!).origin.x;
    });
    expect(played).toEqual(frames);
  });

  const ribbon =
    readFixture('unit-bone-attachment-3d-override-pose.tscn')
      .replaceAll('Skeleton3D', 'Rig')
      .replace('type="Rig"', 'type="Skeleton3D"')
      .replace('[node name="Driver"', follower('Before', 2) + '[node name="Driver"') + follower('After', 2);
  const xy = (x: number, y: number) => ({
    x: expect.closeTo(x, 5),
    y: expect.closeTo(y, 5),
    z: expect.closeTo(0, 5),
  });
  it.each([
    ['b2', 1, 1.3],
    ['b1', 1.3, 1.1],
    ['b3', 0.3, -0.1],
  ] as const)('dispatches a clip on %s to riders in connection order and then to the skin', (bone, x, y) => {
    const tree = liveTreeOfText(ribbon);
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    const seats = runPass(seatBoneAttachments, tree);
    const clip = animatedPose(bone, { position: { x: 1, y: 1, z: 0 } });
    const before = seats.get('Root/Rig/Before')!;
    const after = seats.get('Root/Rig/After')!;
    expect(before.localUnder(clip).origin).toEqual(xy(x, y));
    expect(after.localUnder(clip).origin).toEqual(xy(0.3, -0.1));
    expect(poses.skin.matricesUnder(clip)[2]!.origin).toEqual(xy(0.3, -0.2));
    expect(before.localUnder(null).origin).toEqual(xy(0.3, -0.1));
    expect(after.localUnder(null).origin).toEqual(xy(0.3, -0.1));
  });

  it.each([
    ['disabled', 0, 4, 1, 1.3],
    ['paused only', 0, 2, 1, 1.3],
    ['inherited from disabled parent', 4, 0, 1, 1.3],
    ['pausable under disabled parent', 4, 1, 0.3, -0.1],
    ['always', 0, 3, 0.3, -0.1],
  ] as const)(
    're-arms a playing driver only when its internal process runs (%s)',
    (_, parentMode, driverMode, x, y) => {
      const scene = ribbon
        .replace('bones/0/name =', `process_mode = ${parentMode}\nbones/0/name =`)
        .replace('override_pose = true', `override_pose = true\nprocess_mode = ${driverMode}`);
      const tree = liveTreeOfText(scene);
      const seats = runPass(seatBoneAttachments, tree);
      const clip = animatedPose('b2', { position: { x: 1, y: 1, z: 0 } });
      expect(seats.get('Root/Rig/Before')?.localUnder(clip).origin).toEqual(xy(1, 1.3));
      expect(seats.get('Root/Rig/After')?.localUnder(clip).origin).toEqual(xy(x, y));
      expect(posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES).globalPoseUnder(2, clip).origin).toEqual(
        xy(x, y)
      );
    }
  );

  it('dispatches an instanced external setter that connected before tree entry first', () => {
    const host = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://rig.tscn" id="1"]
[node name="Root" instance=ExtResource("1")]
[node name="Driver" parent="Rig" index="1"]
use_external_skeleton = true
`;
    const scene = ribbon.replace(
      'override_pose = true',
      'override_pose = true\nexternal_skeleton = NodePath("..")'
    );
    const tree = liveTreeOfText(host, { 'res://rig.tscn': scene });
    const seats = runPass(seatBoneAttachments, tree);
    const clip = animatedPose('b2', { position: { x: 1, y: 1, z: 0 } });
    for (const name of ['Before', 'After']) {
      expect(seats.get('Root/Rig/' + name)?.localUnder(clip).origin).toEqual(xy(0.3, -0.1));
    }
  });

  it.each([
    ['inactive', 'active = false', 0.3],
    ['zero settings', 'setting_count = 0', 0.3],
    ['an actual write', 'setting_count = 1', -0.25],
    ['zero influence', 'influence = 0', -0.25],
  ] as const)(
    'dispatches playing drivers only when a bone setter dirties the rig (%s)',
    (_, setting, playingX) => {
      const second = driver('Second', 'Rig', 2, -0.25);
      const copy = `[node name="Copy" type="CopyTransformModifier3D" parent="Rig"]
setting_count = 1
settings/0/apply_bone_name = "b4"
settings/0/reference_bone_name = "b2"
settings/0/copy = 2
settings/0/axes = 7
settings/0/relative = true
${setting}
`;
      const tree = liveTreeOfText(ribbon + second + copy);
      const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
      expect(poses.globalPose(2).origin.x).toBeCloseTo(0.3, 5);
      expect(
        poses.globalPoseUnder(2, {
          bones: new Map(),
          playback: new ModifierPlayback(),
          step: { delta: 0, restarts: true },
        }).origin.x
      ).toBeCloseTo(playingX, 5);
    }
  );

  it.each([2, 3])(
    're-arms a paused driver in mode %i after an internal process and another dirty update',
    (mode) => {
      const writers = driver('First', 'Rig', 1, 3) + driver('Second', 'Rig', 1, 7);
      const drivers = writers.replaceAll(
        'override_pose = true',
        `override_pose = true\nprocess_mode = ${mode}`
      );
      const file = (nodes: string) => {
        const tree = liveTreeOfText(rigWith(2) + nodes + drivers);
        return posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES).globalPose(1).origin.x;
      };
      expect(file('')).toBe(3);
      expect(file(constantDriver)).toBe(7);
    }
  );

  it('keeps the modified bone for both listeners until playback starts', () => {
    const copy = `[node name="Copy" type="CopyTransformModifier3D" parent="Rig"]
setting_count = 1
settings/0/apply_bone_name = "b2"
settings/0/reference_bone_name = "b0"
settings/0/copy = 1
settings/0/axes = 7
settings/0/relative = false
`;
    const tree = liveTreeOfText(ribbon + copy);
    const seats = runPass(seatBoneAttachments, tree);
    expect(seats.get('Root/Rig/Before')?.localUnder(null).origin).toEqual(xy(0, 0.8));
    expect(seats.get('Root/Rig/After')?.localUnder(null).origin).toEqual(xy(0, 0.8));
    const clip = animatedPose('b5', { position: { x: 1, y: 1, z: 0 } });
    expect(seats.get('Root/Rig/Before')?.localUnder(clip).origin).toEqual(xy(0, 0.8));
    expect(seats.get('Root/Rig/After')?.localUnder(clip).origin).toEqual(xy(0.3, -0.1));
    const poses = posedSkeletonOf(tree.at('Root/Rig')!, tree, NO_PATCHES);
    expect(poses.skin.matrices[2]!.origin).toEqual(xy(0, 0.7));
    expect(poses.skin.matricesUnder(clip)[2]!.origin).toEqual(xy(0.3, -0.2));
  });
});
