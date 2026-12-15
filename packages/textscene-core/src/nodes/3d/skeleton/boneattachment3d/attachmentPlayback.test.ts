import { createElement } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AnimationMixer, AnimationClip, Object3D } from 'three';
import { quaternionFromAxisAngle } from '../../../../godot/math/quaternion';
import { usePushedWrites, type PushedClip } from '../../../../r3f/animation/usePushedWrites';
import { newPushStore } from '../../../../r3f/contexts/pushStore.testkit';
import '../limitangularvelocitymodifier3d/index.r3f';
import { animatedPose } from '../../testing/animatedPose.testkit';
import { describe, expect, it, vi } from 'vitest';
import { liveTreeOfText, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import type { BoneTransport } from '../../skeleton3d/poseSample';
import { attachmentClips, playbackFrames } from './attachmentPlayback';
import '../copytransformmodifier3d/index.r3f';

const start = '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n';
const rig = (name: string) => `[node name="${name}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/1/name = "b1"
`;
const follower = (name: string, parent: string, bone = 0) =>
  `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]\nbone_idx = ${bone}\n`;
const writer = (name: string, parent: string, target: string, offset: number, bone = 0) =>
  `[node name="${name}" type="BoneAttachment3D" parent="${parent}"]
bone_idx = ${bone}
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
  const tree = liveTreeOfText(start + scene);
  const plan = playbackFrames(tree, treeSnapshot(tree), new Set(channels.map(([name]) => 'Root/' + name)));
  const clip = attachmentClips({
    name: 'move',
    sample(_time, out) {
      for (const [name, x] of channels)
        out.set('Root/' + name, animatedPose('b0', { position: { x, y: 0, z: 0 } }));
    },
  })(plan);
  const out = new Map<string, BoneTransport>();
  const advance = (time?: number) => {
    if (time !== undefined) {
      out.clear();
      clip.sample(time, out, false, { delta: 0.1, restarts: false });
    } else {
      clip.advanceHeld?.((path, sample) => out.set(path, sample));
    }
  };
  advance(0.1);
  const forRig = (name: string) => {
    const value = out.get('Root/' + name);
    if (!value || !('drawn' in value)) throw new Error('Missing posed rig ' + name);
    return value;
  };
  return { out, forRig, advance, frames: plan.frames };
}

describe('a clip carrying an external bone driver', () => {
  it.each([
    ['B', ['A']],
    ['C', ['A', 'B']],
    ['A', ['A']],
  ] as const)(
    'keeps the signal emitters when instance setters retarget the driver to %s',
    (target, sources) => {
      const base =
        start +
        rig('A') +
        writer('Driver', 'A', '..', 1).replace('use_external_skeleton = true\n', '') +
        follower('Tip', 'A') +
        rig('B') +
        follower('Tip', 'B') +
        rig('C') +
        follower('Tip', 'C');
      const retarget = (resource: string, name: string) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://${resource}.tscn" id="Child"]
[node name="Root" instance=ExtResource("Child")]
[node name="Driver" parent="A" index="0"]
use_external_skeleton = true
external_skeleton = NodePath("${name === 'A' ? '..' : '../../' + name}")
`;
      const tree = liveTreeOfText(retarget(target === 'C' ? 'middle' : 'base', target), {
        'res://base.tscn': base,
        'res://middle.tscn': retarget('base', 'B'),
      });
      const path = 'Root/' + target;
      let key = path;
      const roots = new Set([path, ...sources.map((name) => 'Root/' + name)]);
      const all = playbackFrames(tree, treeSnapshot(tree), roots);
      const clip = attachmentClips({
        name: 'move',
        sample(_t, out) {
          out.set(key, animatedPose('b0', { position: { x: 7, y: 0, z: 0 } }));
        },
      })(all);
      const out = new Map<string, BoneTransport>();
      let time = 0;
      const drive = (name: string) => {
        key = 'Root/' + name;
        out.clear();
        clip.sample(++time, out, false, { delta: 0.1, restarts: false });
        clip.advanceHeld?.((at, pose) => out.set(at, pose));
        const sample = out.get(path)!;
        if (!('drawn' in sample)) throw new Error('Missing attachment sample');
        return sample.locals.get(path + '/Tip')!.origin.x;
      };
      for (const source of sources) {
        expect(drive(target)).toBe(target === 'A' ? 1 : 7);
        expect(drive(source)).toBe(1);
      }
      expect(all.frames.get(path)!.drawn.globalPose(0).origin.x).toBe(1);
    }
  );

  it('starts a newly selected clip from file seats on a tracked passive rig', () => {
    const aCopy = bCopies
      .replace('parent="B"', 'parent="A"')
      .replace(
        'reference_bone_name = "b0"',
        'reference_type = 1\nsettings/0/reference_node = NodePath("../Seat")'
      );
    const passive = rig('A') + follower('Seat', 'A') + follower('Tip', 'A', 1) + aCopy;
    const other = b + writer('Static', '.', '../B', 1);
    const tree = liveTreeOfText(start + passive + other);
    const plan = playbackFrames(tree, treeSnapshot(tree), new Set(['Root/A']));
    const played = (x: number) => {
      const clip = attachmentClips({
        name: 'move',
        sample(_time, out) {
          out.set('Root/A', animatedPose('b0', { position: { x, y: 0, z: 0 } }));
        },
      })(plan);
      return (time: number) => {
        const out = new Map<string, BoneTransport>();
        clip.sample(time, out, false, { delta: 0.1, restarts: false });
        const result = out.get('Root/A')!;
        if (!('drawn' in result)) throw new Error('Expected the passive rig attachment sample');
        return result.locals.get('Root/A/Tip')!.origin.x;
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
      const { forRig, advance } = projected(scene, channels);
      advance(0.2);
      const result = forRig('B');
      expect(result.locals.get('Root/Early')!.origin.x).toBe(9);
      expect(result.locals.get('Root/Late')!.origin.x).toBe(4);
      expect(result.drawn.globalPose(0).origin.x).toBe(4);
      advance();
      expect(forRig('B').locals.get('Root/Early')!.origin.x).toBe(4);
      expect(forRig('B').locals.get('Root/Late')!.origin.x).toBe(4);
    }
  });

  it.each([true, false])('orders the carried writes from two sources with A before C=%s', (aFirst) => {
    const c = rig('C') + follower('Seat', 'C') + writer('DriveB', 'C/Seat', '../../../B', 2);
    const scene = early + b + (aFirst ? a + c : c + a) + late;
    const { forRig, advance } = projected(scene, [
      ['C', 7],
      ['A', 3],
    ]);
    advance();
    const result = forRig('B');
    expect(result.locals.get('Root/Early')!.origin.x).toBe(aFirst ? 4 : 9);
    expect(result.locals.get('Root/Late')!.origin.x).toBe(aFirst ? 9 : 4);
    expect(result.drawn.globalPose(0).origin.x).toBe(aFirst ? 9 : 4);
  });

  it('keeps a settled seek across an unrelated reparse and invalidates a changed driver', () => {
    const back = follower('Seat', 'B') + writer('DriveBack', 'B/Seat', '../../../A', 2, 1);
    const scene = start + rig('B') + back + a + follower('Tip', 'A', 1);
    const project = attachmentClips({
      name: 'move',
      sample(_time, out) {
        out.set('Root/A', animatedPose('b0', { position: { x: 3, y: 0, z: 0 } }));
      },
    });
    const out = new Map<string, BoneTransport>();
    const from = (text: string) => {
      const tree = liveTreeOfText(text);
      const clip = project(playbackFrames(tree, treeSnapshot(tree), new Set(['Root/A'])));
      out.clear();
      clip.sample(0.1, out, false, { delta: 0.1, restarts: false });
      return () => clip.advanceHeld?.((path, pose) => out.set(path, pose));
    };
    const tip = () => {
      const sample = out.get('Root/A')!;
      if (!('drawn' in sample)) throw new Error('Missing return sample');
      return sample.locals.get('Root/A/Tip')!.origin.x;
    };
    const first = from(scene);
    first();
    first();
    expect(tip()).toBe(6);
    from(scene + '[node name="Other" type="Node3D" parent="."]\n');
    expect(tip()).toBe(6);
    const changed = from(scene.replace(',2,0,0)', ',4,0,0)'));
    expect(tip()).toBe(5);
    changed();
    changed();
    expect(tip()).toBe(8);
  });

  it('returns to a different bone on a directly sampled rig during one held seek', () => {
    const back = follower('Seat', 'B') + writer('DriveBack', 'B/Seat', '../../../A', 2, 1);
    const scene = rig('B') + back + a + follower('Tip', 'A', 1);
    const { forRig, advance } = projected(scene, [['A', 3]]);
    expect(forRig('A').locals.get('Root/A/Tip')?.origin.x).toBe(3);
    advance();
    advance();
    expect(forRig('A').locals.get('Root/A/Tip')?.origin.x).toBe(6);
    expect(forRig('A').drawn.globalPose(1).origin.x).toBe(6);
    expect(forRig('B').drawn.globalPose(0).origin.x).toBe(4);
  });

  it.each([2, 8])('settles %i dependent bones and their modifier on a held sample of one rig', (last) => {
    const bones = Array.from({ length: last }, (_, i) => `bones/${i + 2}/name = "b${i + 2}"\n`).join('');
    const chain = Array.from(
      { length: last },
      (_, i) => follower('Seat' + i, 'A', i) + writer('Driver', 'A/Seat' + i, '../..', 1, i + 1)
    )
      .reverse()
      .join('');
    const copy = bCopies
      .replace('parent="B"', 'parent="A"')
      .replace('apply_bone_name = "b1"', `apply_bone_name = "b${last + 1}"`)
      .replace('reference_bone_name = "b0"', `reference_bone_name = "b${last}"`);
    const { forRig, advance, frames } = projected(
      rig('A') + bones + chain + copy + follower('Tip', 'A', last + 1),
      [['A', 3]]
    );
    for (let draw = 0; draw <= last; draw++) advance();
    const sampled = forRig('A');
    expect(sampled.drawn.globalPose(last + 1).origin.x).toBe(3 + last);
    expect(sampled.locals.get('Root/A/Tip')?.origin.x).toBe(3 + last);
    advance();
    const update = vi.spyOn(frames.get('Root/A')!, 'sample');
    advance();
    expect(update).not.toHaveBeenCalled();
  });

  it.each([0, 15])('advances feedback on held and moving draws with %i independent riders', (extra) => {
    const cycle =
      rig('A') +
      'bones/2/name = "b2"\n' +
      follower('Seat', 'A', 1) +
      writer('Driver', 'A/Seat', '../..', 1, 1) +
      bCopies.replace('parent="B"', 'parent="A"').replace('"b1"', '"b2"').replace('"b0"', '"b1"') +
      follower('Tip', 'A', 2) +
      Array.from({ length: extra }, (_, i) => follower('Extra' + i, 'A')).join('');
    const { forRig, advance, frames } = projected(cycle, [['A', 3]]);
    const file = frames.get('Root/A')!.drawn.globalPose(2).origin.x;
    for (const [i, time] of [undefined, undefined, 0.2, 0.3, undefined].entries()) {
      expect(forRig('A').locals.get('Root/A/Tip')!.origin.x).toBe(file + 1 + i);
      advance(time);
    }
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
    const { forRig, out, advance } = projected(scene, [['A', 3]]);
    advance();
    advance();
    expect(forRig('B').drawn.globalPose(1).origin.x).toBe(4);
    expect(forRig('C').locals.get('Root/C/Seat')!.origin.x).toBe(6);
    expect(out.has('Root/Elsewhere')).toBe(false);
  });
});

it('keeps a paused limiter through equivalent frame selection and resamples changed inputs', async () => {
  const scene =
    start +
    rig('A') +
    writer('Driver', 'A', '..', 1, 1) +
    `[node name="Limit" type="LimitAngularVelocityModifier3D" parent="A"]
max_angular_velocity = 1
chain_count = 1
chains/0/root_bone = 0
chains/0/end_bone = 0
`;
  const path = 'Root/A';
  const project = attachmentClips({
    name: 'turn',
    sample(time, out, _back, step) {
      const rotation = quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, time * 2);
      out.set(path, animatedPose('b0', { rotation }, step));
    },
  });
  const select = (text: string) => {
    const tree = liveTreeOfText(text);
    return project(playbackFrames(tree, treeSnapshot(tree), new Set([path])));
  };
  const store = newPushStore<BoneTransport>();
  let angle = 0;
  store.subscribe(path, (pose) => {
    if (!pose || !('drawn' in pose)) return;
    const { z, w } = pose.drawn.poseRotation(0);
    angle = 2 * Math.atan2(z, w);
  });
  const action = new AnimationMixer(new Object3D()).clipAction(new AnimationClip('turn', 1, []));
  const actions = { current: new Map([['turn', action]]) };
  function Driver({ clip, paused }: { clip: PushedClip<BoneTransport>; paused: boolean }) {
    usePushedWrites(store, clip, paused ? 'paused' : 'playing', actions, 1);
    return null;
  }
  const clip = select(scene);
  const renderer = await ReactThreeTestRenderer.create(createElement(Driver, { clip, paused: false }));
  await renderer.advanceFrames(1, 0.1);
  action.time = 1;
  await renderer.advanceFrames(1, 0.75);
  expect(angle).toBeCloseTo(0.75);
  const hold = async (clip: PushedClip<BoneTransport>) => {
    await renderer.update(createElement(Driver, { clip, paused: true }));
    await renderer.advanceFrames(1, 0.1);
  };
  await hold(clip);
  await hold(select(scene + '[node name="Other" type="Node3D" parent="."]\n'));
  expect(angle).toBeCloseTo(0.75);
  await hold(select(scene.replace(',1,0,0)', ',3,0,0)')));
  expect(angle).toBeCloseTo(2);
  await renderer.unmount();
});
