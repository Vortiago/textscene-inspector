import { describe, expect, it } from 'vitest';
import { liveTreeOfText, runPass } from '../../../../r3f/liveSceneTree.testkit';
import type { BoneSample } from '../../skeleton3d/poseSample';
import { attachmentsForClip, clipWithAttachments, playbackFrames } from './attachmentPlayback';
import '../copytransformmodifier3d/index.r3f';

const start = '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n';
const rig = (name: string) => `[node name="${name}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/1/name = "b1"
`;
const follower = (name: string, parent: string, bone = 0) =>
  `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]\nbone_idx = ${bone}\n`;
const writer = (name: string, parent: string, target: string, offset: number) =>
  `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]
bone_idx = 0
override_pose = true
use_external_skeleton = true
external_skeleton = NodePath("${target}")
transform = Transform3D(1,0,0,0,1,0,0,0,1,${offset},0,0)
`;
const early = follower('Early', '.') + 'use_external_skeleton = true\nexternal_skeleton = NodePath("../B")\n';
const late = follower('Late', '.') + 'use_external_skeleton = true\nexternal_skeleton = NodePath("../B")\n';
const a = rig('A') + follower('Seat', 'A') + writer('DriveB', 'A/Seat', '../../../B', 1);
const b = rig('B') + follower('Tip', 'B', 1);
const bCopies = `[node name="Copy" type="CopyTransformModifier3D" parent="B"]
setting_count = 1
settings/0/apply_bone_name = "b1"
settings/0/reference_bone_name = "b0"
settings/0/copy = 1
settings/0/axes = 7
settings/0/relative = false
`;

function projected(scene: string, channels: readonly (readonly [string, number])[]) {
  const frames = runPass(playbackFrames, liveTreeOfText(start + scene));
  const plan = attachmentsForClip(frames, new Set(channels.map(([name]) => 'Root/' + name)));
  const clip = clipWithAttachments(
    {
      name: 'move',
      sample(_time, out) {
        for (const [name, x] of channels)
          out.set('Root/' + name, new Map([['b0', { position: [{ x, y: 0, z: 0 }] }]]));
      },
    },
    plan
  );
  const out = new Map<string, BoneSample>();
  clip.sample(0.1, out, false);
  const forRig = (name: string) => {
    const value = out.get('Root/' + name);
    if (!value || !('drawn' in value)) throw new Error('Missing posed rig ' + name);
    return value;
  };
  return { out, forRig };
}

describe('a clip carrying an external bone driver', () => {
  it('starts a newly selected clip from file seats on a tracked passive rig', () => {
    const aCopy = bCopies
      .replace('parent="B"', 'parent="A"')
      .replace(
        'reference_bone_name = "b0"',
        'reference_type = 1\nsettings/0/reference_node = NodePath("../Seat")'
      );
    const passive = rig('A') + follower('Seat', 'A') + follower('Tip', 'A', 1) + aCopy;
    const other = b + writer('Static', '.', '../B', 1);
    const frames = runPass(playbackFrames, liveTreeOfText(start + passive + other));
    const plan = attachmentsForClip(frames, new Set(['Root/A']));
    const played = (x: number) => {
      const clip = clipWithAttachments(
        {
          name: 'move',
          sample(_time, out) {
            out.set('Root/A', new Map([['b0', { position: [{ x, y: 0, z: 0 }] }]]));
          },
        },
        plan
      );
      return (time: number) => {
        const out = new Map<string, BoneSample>();
        clip.sample(time, out, false);
        const result = out.get('Root/A')!;
        if (!('drawn' in result)) throw new Error('Expected the passive rig attachment sample');
        return result.local('Root/A/Tip')!.origin.x;
      };
    };
    const first = played(3);
    expect(first(0)).toBe(0);
    expect(first(0.1)).toBe(3);
    expect(played(7)(0)).toBe(0);
  });

  it.each([true, false])('samples simultaneous tracks in signal order with A first=%s', (aFirst) => {
    const scene = early + (aFirst ? a + b : b + a) + late;
    for (const channels of [
      [
        ['A', 3],
        ['B', 9],
      ],
      [
        ['B', 9],
        ['A', 3],
      ],
    ] as const) {
      const { forRig } = projected(scene, channels);
      const result = forRig('B');
      expect(result.local('Root/Early')!.origin.x).toBe(9);
      expect(result.local('Root/Late')!.origin.x).toBe(4);
      expect(result.drawn.globalPose(0).origin.x).toBe(4);
    }
  });

  it.each([true, false])('orders the carried writes from two sources with A before C=%s', (aFirst) => {
    const c = rig('C') + follower('Seat', 'C') + writer('DriveB', 'C/Seat', '../../../B', 2);
    const scene = early + b + (aFirst ? a + c : c + a) + late;
    const { forRig } = projected(scene, [
      ['C', 7],
      ['A', 3],
    ]);
    const result = forRig('B');
    expect(result.local('Root/Early')!.origin.x).toBe(aFirst ? 4 : 9);
    expect(result.local('Root/Late')!.origin.x).toBe(aFirst ? 9 : 4);
    expect(result.drawn.globalPose(0).origin.x).toBe(aFirst ? 9 : 4);
  });

  it('runs the carried write before B’s modifier and carries B’s resulting rider to C', () => {
    const scene =
      a +
      b +
      bCopies +
      writer('DriveC', 'B/Tip', '../../../C', 2) +
      rig('C') +
      follower('Seat', 'C') +
      rig('Elsewhere');
    const { forRig, out } = projected(scene, [['A', 3]]);
    expect(forRig('B').drawn.globalPose(1).origin.x).toBe(4);
    expect(forRig('C').local('Root/C/Seat')!.origin.x).toBe(6);
    expect(out.has('Root/Elsewhere')).toBe(false);
  });
});
