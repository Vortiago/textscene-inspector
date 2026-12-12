import { describe, expect, it } from 'vitest';
import { identityTransform3D, transform3DFromQuaternionScale } from '../../../../godot/math/transform3d';
import { quaternionFromAxisAngle } from '../../../../godot/math/quaternion';
import { constraintRibbon } from '../shared/testing/constraintRibbon';
import { readAimModifier } from './aimModifier';
import type { AimSetting } from './types';

const aim = constraintRibbon<AimSetting>('aim-modifier', readAimModifier);
const target = { ...identityTransform3D(), origin: { x: 0.5, y: -0.1, z: 0 } };

describe('readAimModifier', () => {
  it.each(['node', 'bone'])('aims b3 at the %s in the ribbon, with the same endpoint as Godot', (kind) => {
    const pose =
      kind === 'node'
        ? aim()
        : aim({
            settings: [{ referenceType: 0, referenceBoneName: 'b0', referenceBone: 1, applyBone: 1 }],
            bones: {
              0: { parent: -1, position: { x: -0.6, y: -0.3, z: 0 } },
              1: { parent: -1, position: { x: 0, y: 0.3, z: 0 } },
            },
          });
    expect(pose.poseRotation(3)).toEqual({
      x: 0,
      y: 0,
      z: expect.closeTo(-0.90181, 5),
      w: expect.closeTo(0.432133, 5),
    });
    expect(pose.globalPose(5).origin).toEqual({
      x: expect.closeTo(-0.199709, 5),
      y: expect.closeTo(-0.144689, 5),
      z: 0,
    });
  });
  it.each([
    [{}, 0.258818, 0.965926],
    [{ useEuler: true }, 0.258818, 0.965926],
    [{ relative: false }, 0.258818, 0.965926],
    [{ amount: 0.5 }, 0.130526, 0.991445],
  ] as const)('matches Godot on b4 with %o', (setting, z, w) => {
    const pose = aim({ target, settings: [{ applyBoneName: 'b4', ...setting }] });
    expect(pose.poseRotation(4)).toEqual({ x: 0, y: 0, z: expect.closeTo(z, 5), w: expect.closeTo(w, 5) });
  });
  it('uses the rest origin when relative is false and leaves the posed translation untouched', () => {
    const pose = aim({ bones: { 3: { position: { x: 4, y: 3, z: 2 } } }, settings: [{ relative: false }] });
    expect(pose.poseRotation(3)).toEqual(aim().poseRotation(3));
    expect(pose.posePosition(3)).toEqual({ x: 4, y: 3, z: 2 });
  });
  it('turns about only the primary axis when the secondary turn is disabled', () => {
    const pose = aim({
      target,
      settings: [{ applyBoneName: 'b4', useEuler: true, useSecondaryRotation: false }],
    });
    expect(pose.poseRotation(4)).toEqual({ x: 0, y: 0, z: 0, w: 1 });
  });
  it('removes the skeleton rotation and translation but keeps the distance along each axis', () => {
    const skeleton = transform3DFromQuaternionScale(
      quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, Math.PI / 2),
      { x: 3, y: 2, z: 1 },
      { x: 1, y: 2, z: 0 }
    );
    const pose = aim({ skeleton, target: { ...identityTransform3D(), origin: { x: 1.3, y: 1.4, z: 0 } } });
    expect(pose.poseRotation(3).z).toBeCloseTo(-0.90181, 5);
  });
  it.each([
    { referenceType: 0, referenceBoneName: 'b3' },
    { referenceNode: '' },
    { referenceNode: 'missing' },
    { applyBoneName: 'missing' },
    { amount: 0 },
  ])('does not write for %o', (setting) => {
    expect(aim({ settings: [setting] }).didWrite).toBe(false);
  });
  it('turns +Y to +X exactly at the float32 zero threshold', () => {
    const pose = aim({
      bones: { 0: { position: { x: 0, y: 0, z: 0 } } },
      target: { ...identityTransform3D(), origin: { x: 0.00001, y: 0, z: 0 } },
      settings: [{ applyBoneName: 'b0', forwardAxis: 2 }],
    });
    expect(pose.poseRotation(0)).toEqual({
      x: 0,
      y: 0,
      z: expect.closeTo(-Math.SQRT1_2, 6),
      w: expect.closeTo(Math.SQRT1_2, 6),
    });
  });
  it('skips a coincident target', () => {
    expect(
      aim({
        settings: [{ applyBoneName: 'b0' }],
        target: { ...identityTransform3D(), origin: { x: 0, y: 0.5, z: 0 } },
      }).didWrite
    ).toBe(false);
  });
});
