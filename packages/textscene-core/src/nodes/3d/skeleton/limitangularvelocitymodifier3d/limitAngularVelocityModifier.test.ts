import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { quaternionFromAxisAngle } from '../../../../godot/math/quaternion';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { makeNode } from '../../../../parser/testing/parserKit';
import {
  animationPass,
  BonePoses,
  ModifierPlayback,
  newBone,
  type AnimatedPose,
  type PoseModifier,
} from '../../skeleton3d/skeletonPose';
import { readLimitAngularVelocityModifier } from './limitAngularVelocityModifier';
import './index';

function modifier(properties: Record<string, string> = {}) {
  const node = makeNode('Limit', 'LimitAngularVelocityModifier3D', {
    rawProperties: {
      max_angular_velocity: '1',
      chain_count: '1',
      'chains/0/root_bone': '0',
      'chains/0/end_bone': '0',
      ...properties,
    },
  });
  return readLimitAngularVelocityModifier(node, {
    skeletonGlobal: identityTransform3D(),
    nodeGlobal: () => null,
  });
}

const turn = (angle: number) => quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, angle);
const angleOf = (poses: BonePoses, index: number) => {
  const { z, w } = poses.poseRotation(index);
  return 2 * Math.atan2(z, w);
};

function clip(properties: Record<string, string> = {}, before: PoseModifier[] = []) {
  const bones = [newBone('b0'), { ...newBone('b1'), parent: 0 }, { ...newBone('b2'), parent: 1 }];
  const poses = new BonePoses(bones, false);
  const edits = [...before, modifier(properties)!];
  const play = new ModifierPlayback();
  return (angle: number, delta = 1 / 60) => {
    poses.reset();
    const tracks = new Map(bones.map(({ name }) => [name, { rotation: [turn(angle)] }] as const));
    animationPass(tracks, 1, () => {}).edit(poses);
    play.apply(poses, edits, { delta, restarts: false });
    return bones.map((_, i) => angleOf(poses, i));
  };
}

describe('LimitAngularVelocityModifier3D', () => {
  it('turns one radian per second while a clip turns two', () => {
    const sample = clip();
    sample(0, 0);
    for (let step = 1; step <= 60; step++) {
      const [angle] = sample((2 * step) / 60);
      if ([6, 30, 60].includes(step)) expect(angle).toBeCloseTo(step / 60, 3);
    }
  });
  it('turns back across the loop and catches the clip again', () => {
    const sample = clip();
    const measured = new Map([
      [60, 0.9833],
      [66, 0.8833],
      [78, 0.6833],
      [84, 0.7167],
      [90, 0.8167],
    ]);
    for (let frame = 1; frame <= 90; frame++) {
      const [angle] = sample(((frame - 1) % 60) / 30);
      if (measured.has(frame)) expect(angle).toBeCloseTo(measured.get(frame)!, 3);
    }
  });
  it.each([
    [0, 0.25, 0],
    [-1, 0.25, -0.25],
    [100, 0.25, 1],
    [1, 0, 0],
  ])('uses velocity %s and delta %s', (speed, delta, angle) => {
    const sample = clip({ max_angular_velocity: String(speed) });
    sample(0);
    expect(sample(1, delta)[0]).toBeCloseTo(angle, 5);
  });
  it.each([
    [-1, true],
    [0, false],
    [1, true],
    [100, false],
  ] as const)('requests another held frame at velocity %s only while still moving', (speed, moving) => {
    const poses = new BonePoses([newBone('b0')], false);
    const edits = [modifier({ max_angular_velocity: String(speed) })!];
    const playback = new ModifierPlayback();
    playback.apply(poses, edits, { delta: 0, restarts: true });
    poses.setPoseRotation(0, turn(1));
    const step: AnimatedPose['step'] = { delta: 0.25, restarts: false };
    playback.apply(poses, edits, step);
    expect(!!step.needsFrame).toBe(moving);
  });
  it('keeps the rotation after earlier edits and blends only the output', () => {
    const sample = clip({ influence: '0.5' }, [
      {
        influence: 1,
        edit(poses) {
          poses.setPoseRotation(0, turn(angleOf(poses, 0) + 0.2));
        },
      },
    ]);
    sample(0);
    expect(sample(1, 0.2)[0]).toBeCloseTo(0.8, 5);
    expect(sample(1, 0.2)[0]).toBeCloseTo(0.9, 5);
  });
  it('uses names first and limits only bones outside an excluded chain', () => {
    const sample = clip({
      exclude: 'true',
      'chains/0/root_bone_name': '"b1"',
      'chains/0/end_bone_name': '"b2"',
    });
    sample(0);
    expect(sample(1, 0.25)).toEqual([0.25, 1, 1].map((n) => expect.closeTo(n, 5)));
  });
  it('traverses intermediate joints and limits overlapping chains just once', () => {
    const poses = new BonePoses(
      [newBone('b0'), { ...newBone('b1'), parent: 0 }, { ...newBone('b2'), parent: 1 }],
      false
    );
    const played = modifier({
      chain_count: '2',
      'chains/0/root_bone': '1',
      'chains/0/end_bone': '2',
      'chains/1/root_bone': '0',
      'chains/1/end_bone': '2',
    })!.play!();
    played(poses, 0);
    for (let i = 0; i < poses.boneCount; i++) poses.setPoseRotation(i, turn(1));
    const writes = vi.spyOn(poses, 'setPoseRotation');
    played(poses, 0.25);
    expect(writes.mock.calls.map(([bone]) => bone)).toEqual([1, 2, 0]);
    for (let i = 0; i < poses.boneCount; i++) expect(angleOf(poses, i)).toBeCloseTo(0.25, 5);
  });
  it('limits both low and high chain indices when the count exceeds ten thousand', () => {
    const sample = clip({
      chain_count: '10001',
      'chains/10000/root_bone': '2',
      'chains/10000/end_bone': '2',
    });
    sample(0);
    expect(sample(1, 0.25)).toEqual([0.25, 1, 0.25].map((n) => expect.closeTo(n, 5)));
  });
  it('skips missing names and out-of-range indices', () => {
    const sample = clip({
      chain_count: '2',
      'chains/0/end_bone_name': '"missing"',
      'chains/1/root_bone': '0',
      'chains/1/end_bone': '3',
    });
    sample(0);
    expect(sample(1)).toEqual([1, 1, 1].map((n) => expect.closeTo(n, 5)));
  });
  it('skips an unrelated end bone and warns once', () => {
    const warning = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const poses = new BonePoses([newBone('b0'), newBone('b1')], false);
    const edit = modifier({
      chain_count: '10001',
      'chains/0/root_bone': '-1',
      'chains/10000/root_bone': '1',
      'chains/10000/end_bone': '0',
    })!;
    edit.edit(poses);
    expect(poses.didWrite).toBe(false);
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('Chains[10000]'));
    edit.play!()(poses, 0.25);
    expect(poses.didWrite).toBe(false);
    expect(warning).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('End bone must be the same as or a child of root bone')
    );
    warning.mockRestore();
  });
  it('leaves a still pose alone and disables inactive nodes', () => {
    const poses = new BonePoses([{ ...newBone('b0'), rotation: turn(1) }], false);
    modifier()!.edit(poses);
    expect(poses.didWrite).toBe(false);
    expect(modifier({ active: 'false' })).toBeNull();
  });
});
