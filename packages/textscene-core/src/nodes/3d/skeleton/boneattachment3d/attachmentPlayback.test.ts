import { createElement } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Transform3D } from '../../../../godot/math/transform3d';
import { quaternionFromAxisAngle } from '../../../../godot/math/quaternion';
import { AnimationLoopMode } from '../../../../godot/scene/animation';
import { stage } from '../../../../r3f/animation/clipPlayback/clipPlayback.testkit';
import { PushedWriter } from '../../../../r3f/animation/pushedWriter';
import {
  usePushedWrites,
  type PlaybackStep,
  type PushedClip,
} from '../../../../r3f/animation/usePushedWrites';
import { newPushStore } from '../../../../r3f/contexts/pushStore.testkit';
import '../limitangularvelocitymodifier3d/index.r3f';
import { animatedPose } from '../../testing/animatedPose.testkit';
import { describe, expect, it, vi } from 'vitest';
import { liveTreeOfText, treeSnapshot, runPass } from '../../../../r3f/liveSceneTree.testkit';
import type { BoneTransport, SampledSkeleton } from '../../skeleton3d/poseSample';
import { attachmentClips, playbackFrames } from './attachmentPlayback';
import '../copytransformmodifier3d/index.r3f';
import '../lookatmodifier3d/index.r3f';
import '../../meshinstance3d/index';
import { bindMeshesToSkeletons } from '../../skeleton3d/skeletonBindings';
import { seatBoneAttachments } from './boneAttachmentSeats';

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

async function play(clip: PushedClip<BoneTransport>) {
  const store = newPushStore<BoneTransport>();
  const writer = new PushedWriter(store);
  const at = stage('AnimationPlayer', AnimationLoopMode.NONE);
  at.standAt(0);
  const playback = {
    playheadOf: () => at.playback.playheadOf('slide'),
    get writtenAt() {
      return at.playback.writtenAt;
    },
  };
  function Driver({ selected, paused }: { selected: PushedClip<BoneTransport>; paused: boolean }) {
    usePushedWrites(writer, selected, playback, {
      playState: paused ? 'paused' : 'playing',
      playbackSpeed: 1,
      seeks: 0,
      isRuntime: false,
    });
    return null;
  }
  const view = (selected: PushedClip<BoneTransport>, paused = false) =>
    createElement(Driver, { selected, paused });
  const renderer = await ReactThreeTestRenderer.create(view(clip));
  return { store, at, renderer, view };
}

describe('a held sample of a skeleton that another driver covers', () => {
  const limit = (
    parent: string
  ) => `[node name="Limit" type="LimitAngularVelocityModifier3D" parent="${parent}"]
max_angular_velocity = 1.0
chain_count = 1
chains/0/root_bone = 0
chains/0/end_bone = 0
`;
  const turn = { rotation: quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, 1) };

  /** A clip that turns A and C at once, while the limiter of each lets it turn on. A drives B. */
  function turning() {
    const c = rig('C') + limit('C') + follower('Tip', 'C');
    const tree = liveTreeOfText(start + a + limit('A') + b + c);
    const pose: Record<string, Parameters<typeof animatedPose>[1]> = { A: {}, C: {} };
    const clip = attachmentClips({
      name: 'turn',
      sample(_time, out) {
        for (const [name, keyed] of Object.entries(pose)) out.set('Root/' + name, animatedPose('b0', keyed));
      },
    })(playbackFrames(tree, treeSnapshot(tree), new Set(['Root/A', 'Root/C'])));
    const out = new Map<string, BoneTransport>();
    const sample = (step: PlaybackStep) => {
      clip.sample(0.1, out, false, step);
      return step;
    };
    sample({ delta: 0, restarts: true });
    Object.assign(pose, { A: turn, C: turn });
    sample({ delta: 0.1, restarts: false });
    const angles = () =>
      ['A', 'C'].map((name) => {
        const value = out.get('Root/' + name);
        const { basis_x, basis_y } = (value as SampledSkeleton).drawn.globalPose(0);
        return Math.atan2(basis_y.x, basis_x.x);
      });
    const hold = (...covered: string[]) =>
      sample({ delta: 0.1, restarts: false, isCovered: (key) => covered.includes(key) });
    return { angles, hold, sample, clip, out, pose };
  }

  it('stands while the other skeleton of the clip turns on, and turns on once it shows', () => {
    const { angles, hold } = turning();
    const [aBefore, cBefore] = angles() as [number, number];
    hold('Root/A');
    expect(angles()).toEqual([aBefore, expect.closeTo(cBefore + 0.1, 4)]);
    hold();
    expect(angles()).toEqual([aBefore + 0.1, cBefore + 0.2].map((angle) => expect.closeTo(angle, 4)));
  });

  it('turns on to the last sample that was played, since a held one writes no track', () => {
    const { angles, hold, pose } = turning();
    const other = { rotation: quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, -1) };
    Object.assign(pose, { A: other, C: other });
    for (let step = 0; step < 12; step++) hold();
    expect(angles()).toEqual([1, 1].map((angle) => expect.closeTo(angle, 4)));
  });

  it('tells that it turns as long as it has a turn left and shows', () => {
    const { hold, clip } = turning();
    const isTurning = (...covered: string[]) => clip.isTurning!((key) => covered.includes(key));
    expect([isTurning('Root/A', 'Root/C'), isTurning('Root/A'), isTurning()]).toEqual([false, true, true]);
    for (let step = 0; step < 12; step++) hold();
    expect(isTurning()).toBe(false);
  });

  it('turns no more on a skeleton that the clip stopped keying', () => {
    const { sample, clip, pose } = turning();
    delete pose.A;
    sample({ delta: 0.1, restarts: false });
    expect(clip.isTurning!((key) => key === 'Root/C')).toBe(false);
  });
});

describe('a clip carrying an external bone driver', () => {
  it('projects fresh tracks whenever the caller samples at the same time', () => {
    const channels: [string, number][] = [['A', 3]];
    const { forRig, advance } = projected(a + b, channels);
    expect(forRig('A').locals.get('Root/A/Seat')!.origin.x).toBe(3);
    channels[0] = ['A', 7];
    advance(0.1);
    expect(forRig('A').locals.get('Root/A/Seat')!.origin.x).toBe(7);
  });

  it('drops pending carried writes when the clip produces an empty sample', () => {
    const channels: [string, number][] = [['A', 3]];
    const { out, advance } = projected(a + b, channels);
    channels.length = 0;
    advance(0.2);
    advance();
    expect(out.size).toBe(0);
    channels.push(['A', 7]);
    advance(0.3);
    expect(out.has('Root/B')).toBe(false);
  });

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

  it('keeps a settled seek across an unrelated reparse and invalidates a changed driver', async () => {
    const back = follower('Seat', 'B') + writer('DriveBack', 'B/Seat', '../../../A', 2, 1);
    const scene = start + rig('B') + back + a + follower('Tip', 'A', 1);
    const project = attachmentClips({
      name: 'move',
      sample(_time, out) {
        out.set('Root/A', animatedPose('b0', { position: { x: 3, y: 0, z: 0 } }));
      },
    });
    const from = (text: string) => {
      const tree = liveTreeOfText(text);
      return project(playbackFrames(tree, treeSnapshot(tree), new Set(['Root/A'])));
    };
    const { store, at, renderer, view } = await play(from(scene));
    at.standAt(0.1);
    let tip: number | undefined;
    store.subscribe('Root/A', (pose) => {
      tip = pose && 'drawn' in pose ? pose.locals.get('Root/A/Tip')?.origin.x : undefined;
    });
    await renderer.advanceFrames(3, 0.1);
    expect(tip).toBe(6);
    await renderer.update(view(from(scene + '[node name="Other" type="Node3D" parent="."]\n')));
    await renderer.advanceFrames(1, 0.1);
    expect(tip).toBe(6);
    await renderer.update(view(from(scene.replace(',2,0,0)', ',4,0,0)'))));
    await renderer.advanceFrames(1, 0.1);
    expect(tip).toBe(5);
    await renderer.advanceFrames(2, 0.1);
    expect(tip).toBe(8);
    await renderer.unmount();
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
  const clip = select(scene);
  const { store, at, renderer, view } = await play(clip);
  let angle = 0;
  store.subscribe(path, (pose) => {
    if (!pose || !('drawn' in pose)) return;
    const { z, w } = pose.drawn.poseRotation(0);
    angle = 2 * Math.atan2(z, w);
  });
  await renderer.advanceFrames(1, 0.1);
  at.standAt(1);
  await renderer.advanceFrames(1, 0.75);
  expect(angle).toBeCloseTo(0.75);
  const hold = async (clip: PushedClip<BoneTransport>) => {
    await renderer.update(view(clip, true));
    await renderer.advanceFrames(1, 0.1);
  };
  await hold(clip);
  await hold(select(scene + '[node name="Other" type="Node3D" parent="."]\n'));
  expect(angle).toBeCloseTo(0.75);
  await hold(select(scene.replace(',1,0,0)', ',3,0,0)')));
  expect(angle).toBeCloseTo(2);
  await renderer.unmount();
});

async function heldExpoTurn(frames: number) {
  const tree = liveTreeOfText(
    start +
      rig('A') +
      writer('Driver', 'A', '..', 1, 1) +
      follower('Seat', 'A') +
      `[node name="Look" type="LookAtModifier3D" parent="A"]
bone_name = "b0"
target_node = NodePath("../../Target")
forward_axis = 3
primary_rotation_axis = 2
duration = 0.5
transition_type = 5
ease_type = 0
[node name="Target" type="Node3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)
[node name="Mesh" type="MeshInstance3D" parent="."]
skeleton = NodePath("../A")
`
  );
  const skin = runPass(bindMeshesToSkeletons, tree).get('Root/Mesh')!;
  const seat = runPass(seatBoneAttachments, tree).get('Root/A/Seat')!;
  const clip = attachmentClips({
    name: 'turn',
    sample(_time, out, _back, step) {
      out.set('Root/A', animatedPose('b0', { position: { x: 0, y: 0, z: 0 } }, step));
    },
  })(playbackFrames(tree, treeSnapshot(tree)));
  const { store, renderer } = await play(clip);
  const matrices: Transform3D[] = [];
  const locals: Transform3D[] = [];
  store.subscribe('Root/A', (pose) => {
    if (!pose || !('drawn' in pose)) return;
    matrices.push(skin.matricesUnder(pose)[0]!);
    locals.push(seat.localUnder(pose));
  });
  await renderer.advanceFrames(frames, 1 / 60);
  await renderer.unmount();
  return { matrices, locals };
}

describe('an EXPO turn at fixed editor clip time', () => {
  it('keeps the skin and attachment together on every frame of the turn', async () => {
    const { matrices, locals } = await heldExpoTurn(32);
    expect(matrices).toHaveLength(32);
    expect(locals).toEqual(matrices);
  });

  it('reaches the target one frame after the last eased angle', async () => {
    const { matrices } = await heldExpoTurn(32);
    const angles = matrices.map((matrix) => Math.atan2(matrix.basis_y.x, matrix.basis_x.x));
    expect(angles[0]).toBe(0);
    expect(angles[30]).toBeCloseTo(1.56922555, 5);
    expect(angles[31]).toBeCloseTo(Math.PI / 2, 5);
  });

  it('stops publishing once the turn settles', async () => {
    const { matrices } = await heldExpoTurn(35);
    expect(matrices).toHaveLength(32);
  });
});
