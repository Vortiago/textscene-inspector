import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d.js';
import { makeNode } from '../../../../parser/testing/parserKit.js';
import { BonePoses, ModifierPlayback, newBone, poseUnder } from '../../skeleton3d/skeletonPose.js';
import { readLookAtModifier } from './lookAtModifier.js';
import './index.js';

const right = { x: 1, y: 0, z: 0 };
const left = { ...right, x: -1 };

function rig(overrides: Record<string, string> = {}) {
  const node = makeNode('Mod', 'LookAtModifier3D', {
    rawProperties: {
      bone_name: '"b0"',
      target_node: 'NodePath("../Target")',
      forward_axis: '3',
      primary_rotation_axis: '2',
      duration: '0.5',
      ...overrides,
    },
  });
  const playback = new ModifierPlayback();
  const poses = new BonePoses([newBone('b0'), { ...newBone('b1'), parent: 0 }], false);
  function modifier(origin: typeof right) {
    const target = { ...identityTransform3D(), origin };
    const edit = readLookAtModifier(node, {
      skeletonGlobal: identityTransform3D(),
      nodeGlobal: () => target,
    })!;
    return { ...edit, source: { path: 'Mod', properties: node.properties } };
  }
  function frame(delta: number, origin = right, restarts = false) {
    poses.reset();
    const step = { delta, restarts, needsFrame: false };
    playback.apply(poses, [modifier(origin)], step);
    const rotation = poses.poseRotation(0);
    return { rotation, angle: 2 * Math.atan2(rotation.z, rotation.w), needsFrame: step.needsFrame };
  }
  const still = poseUnder(poses, [modifier(right)]).poseRotation(0);
  return { frame, still };
}

describe('LookAtModifier3D playback', () => {
  // Godot 4.6.3, modification_processed at 60 Hz.
  it.each([
    { name: 'linear', transition_type: '0', ease_type: '0', angles: [0.3142, 0.6283, 1.2566, 1.5708] },
    { name: 'sine out', transition_type: '1', ease_type: '1', angles: [0.4854, 0.9233, 1.4939, 1.5708] },
  ])('matches the $name turn', ({ transition_type, ease_type, angles }) => {
    const { frame, still } = rig({ transition_type, ease_type });
    expect(frame(0)).toEqual({ rotation: still, angle: 0, needsFrame: true });
    const samples = Array.from({ length: 30 }, () => frame(1 / 60));
    [6, 12, 24, 30].forEach((n, i) => expect(samples[n - 1]!.angle).toBeCloseTo(angles[i]!, 3));
    expect(samples[29]!.needsFrame).toBe(false);
  });

  it('resets to the still pose on replay', () => {
    const { frame, still } = rig();
    frame(0);
    frame(0.5);
    expect(frame(0, right, true).rotation).toEqual(still);
  });

  it.each(['0', '3'])('settles on the frame after the final EXPO sample for ease %s', (ease_type) => {
    const { frame } = rig({ transition_type: '5', ease_type });
    frame(0);
    const samples = Array.from({ length: 30 }, () => frame(1 / 60));
    expect(samples[29]!.angle).toBeCloseTo(ease_type === '0' ? 1.56922555 : 1.570011, 5);
    expect(samples[29]!.needsFrame).toBe(true);
    const settled = frame(1 / 60);
    expect(settled.angle).toBeCloseTo(1.57079637, 5);
    expect(settled.needsFrame).toBe(false);
  });

  it('starts a second flip from the previous frame across rebuilt target reads', () => {
    const { frame } = rig();
    frame(0);
    const angles = Array.from({ length: 24 }, (_, i) => frame(1 / 60, i < 12 ? right : left).angle);
    expect(angles[11]).toBeCloseTo(0.628319, 5);
    expect(angles[12]).toBeCloseTo(0.555015, 5);
    expect(angles[23]).toBeCloseTo(-0.251328, 5);
  });

  it.each<Record<string, string>>([
    { symmetry_limitation: 'true', primary_limit_angle: '4.0' },
    {
      symmetry_limitation: 'false',
      primary_positive_limit_angle: '2.0',
      primary_negative_limit_angle: '2.0',
    },
  ])('turns through rest when crossing behind a limited bone, symmetry $symmetry_limitation', (settings) => {
    const { frame } = rig({ use_angle_limitation: 'true', ...settings });
    const start = { ...right, y: 1 };
    const end = { ...left, y: 1 };
    frame(0, start);
    const angles = Array.from({ length: 45 }, (_, i) => frame(1 / 60, i < 30 ? start : end).angle);
    expect(angles[29]).toBeCloseTo(2, 5);
    expect(angles[30]).toBeCloseTo(1.866667, 5);
    expect(angles[44]).toBeCloseTo(0, 5);
  });

  it.each(['0', '0.000001'])('applies the destination every frame for duration %s', (duration) => {
    const { frame, still } = rig({ duration });
    expect(frame(0).rotation).toEqual(still);
    expect(frame(1 / 60).angle).toBeCloseTo(Math.PI / 2, 5);
    expect(frame(1 / 60, left).angle).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('extrapolates backwards for a negative duration', () => {
    const { frame } = rig({ duration: '-0.5' });
    frame(0);
    expect(frame(0.25).angle).toBeCloseTo(-Math.PI / 4, 5);
    expect(frame(0.25).angle).toBeCloseTo(-Math.PI / 2, 5);
  });

  it('finishes in one long step', () => {
    const { frame } = rig();
    frame(0);
    const finished = frame(2);
    expect(finished.angle).toBeCloseTo(Math.PI / 2, 5);
    expect(finished.needsFrame).toBe(false);
  });

  it('restarts when entering or leaving the primary axis', () => {
    const { frame } = rig();
    frame(0);
    frame(0.5);
    expect(frame(0.25, { x: 0, y: 0, z: 1 }).angle).toBeCloseTo(Math.PI / 4, 5);
    expect(frame(0.25).angle).toBeCloseTo((3 * Math.PI) / 8, 5);
  });
});
