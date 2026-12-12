import { describe, expect, it } from 'vitest';
import {
  identityTransform3D,
  transform3DFromQuaternionScale,
  transform3DXform,
} from '../../../../godot/math/transform3d';
import { quaternionFromAxisAngle } from '../../../../godot/math/quaternion';
import { constraintRibbon } from '../shared/testing/constraintRibbon';
import { readTwoBoneIK } from './twoBoneIK';
import type { TwoBoneSetting } from './types';

const pose = constraintRibbon<TwoBoneSetting>('two-bone-ik', readTwoBoneIK);
const at = (x: number, y: number, z = 0) => ({ ...identityTransform3D(), origin: { x, y, z } });
const angle = (x: number, y: number, z: number, w: number) => ({
  x: expect.closeTo(x, 5),
  y: expect.closeTo(y, 5),
  z: expect.closeTo(z, 5),
  w: expect.closeTo(w, 5),
});
const baseRoot = angle(0, 0, 0.603014, 0.797731);
const baseMiddle = angle(0, 0, -0.957362, 0.288892);

describe('readTwoBoneIK', () => {
  // Local rotations sampled at modification_processed in Godot 4.6.3.
  it.each([
    ['ribbon', {}, baseRoot, baseMiddle],
    [
      'opposite pole',
      { pole: at(-0.5, 0) },
      angle(0, 0, -0.106651, 0.994297),
      angle(0, 0, 0.228492, 0.973546),
    ],
    ['out of reach', { target: at(1.2, 0.3) }, angle(0, 0, 0.707107, 0.707107), angle(0, 0, -0.5, 0.866025)],
    [
      'rolled',
      { settings: [{ poleDirection: 5 }] },
      angle(0.426395, -0.564081, -0.426395, -0.564081),
      angle(-0.592927, 0.342327, 0.364435, -0.631219),
    ],
    [
      'extended b4',
      { settings: [{ endBoneName: 'b4', extendEndBone: true, endBoneLength: 0.2 }] },
      baseRoot,
      baseMiddle,
    ],
    ['immutable axes', { mutableBoneAxes: false }, baseRoot, baseMiddle],
    [
      'reversed root and middle',
      { settings: [{ rootBoneName: 'b3', middleBoneName: 'b1' }] },
      angle(0, 0, 0.27877, 0.960358),
      angle(0, 0, -0.238757, 0.971079),
    ],
    [
      'mutable offsets',
      { bones: { 3: { position: at(0.1, -0.3).origin } } },
      angle(0, 0, 0.514496, 0.857493),
      angle(0, 0, -0.965926, 0.258819),
    ],
    [
      'fixed offsets',
      { mutableBoneAxes: false, bones: { 3: { position: at(0.1, -0.3).origin } } },
      baseRoot,
      baseMiddle,
    ],
    [
      'virtual +X',
      {
        settings: [
          {
            useVirtualEnd: true,
            extendEndBone: true,
            endBoneDirection: 0,
            endBoneLength: 0.4,
            endBoneName: '',
          },
        ],
      },
      baseRoot,
      angle(0, 0, 0.881235, 0.472679),
    ],
    [
      'inside minimum reach',
      { target: at(0.05, 0.3), settings: [{ endBoneName: 'b4' }] },
      angle(0, 0, 0.707107, 0.707107),
      angle(0, 0, 0.866025, 0.5),
    ],
    [
      'rotated parent',
      { bones: { 0: { rotation: quaternionFromAxisAngle({ x: 1, y: 0, z: 0 }, 0.7) } } },
      angle(-0.267338, 0, 0.590049, 0.761822),
      angle(-0.450811, 0, -0.781984, 0.430431),
    ],
  ] as const)('matches Godot on the %s', (_label, options, b1, b3) => {
    const result = pose(options);
    expect(result.poseRotation(1)).toEqual(b1);
    expect(result.poseRotation(3)).toEqual(b3);
  });

  it('solves a middle bone above the root without a parent of its own', () => {
    const result = pose({ settings: [{ middleBoneName: 'b0' }] });
    expect(result.poseRotation(0)).toEqual(angle(0, 0, 0.266634, 0.963798));
    expect(result.poseRotation(1)).toEqual(angle(0, 0, 0.266634, 0.963798));
  });
  it('uses the affine inverse of the skeleton for both scene nodes', () => {
    const skeleton = transform3DFromQuaternionScale(
      quaternionFromAxisAngle({ x: 0, y: 0, z: 1 }, 1),
      { x: 2, y: 3, z: 4 },
      { x: 1, y: -2, z: 3 }
    );
    const world = (x: number, y: number) => ({
      ...identityTransform3D(),
      origin: transform3DXform(skeleton, at(x, y).origin),
    });
    const result = pose({ skeleton, target: world(0.3, -0.2), pole: world(0.8, 0.4) });
    expect(result.poseRotation(1)).toEqual(baseRoot);
    expect(result.poseRotation(3)).toEqual(baseMiddle);
  });
  it('uses the index only for unnamed bones', () => {
    const result = pose({
      settings: [
        { rootBoneName: '', rootBone: 1, middleBoneName: '', middleBone: 3, endBoneName: '', endBone: 5 },
      ],
    });
    expect(result.poseRotation(1)).toEqual(baseRoot);
    expect(result.poseRotation(3)).toEqual(baseMiddle);
  });
  it('turns a custom vector onto the same plane as the corresponding signed axis', () => {
    const rolled = pose({ settings: [{ poleDirection: 5 }] });
    const custom = pose({ settings: [{ poleDirection: 7, poleDirectionVector: { x: 0, y: 0, z: 2 } }] });
    expect(custom.poseRotation(1)).toEqual(rolled.poseRotation(1));
    expect(custom.poseRotation(3)).toEqual(rolled.poseRotation(3));
  });
  it('uses each preceding edit and skips invalid settings in between', () => {
    const first = { rootBoneName: 'b0', middleBoneName: 'b2', endBoneName: 'b4' };
    const result = pose({ settings: [first, { poleNode: '' }, {}] });
    expect(result.poseRotation(0)).toEqual(pose({ settings: [first] }).poseRotation(0));
    expect(result.poseRotation(1)).not.toEqual(pose().poseRotation(1));
    expect(result.poseRotation(1)).not.toEqual(pose({ settings: [{}, first] }).poseRotation(1));
  });
  it.each([
    { target: null },
    { pole: null },
    { target: at(0, 0.3) },
    { settings: [{ poleNode: '' }] },
    { settings: [{ targetNode: '' }] },
    { settings: [{ rootBoneName: 'missing', rootBone: 1 }] },
    { settings: [{ middleBoneName: 'missing', middleBone: 3 }] },
    { settings: [{ endBoneName: 'missing', endBone: 5 }] },
    { settings: [{ endBoneName: '', endBone: 99 }] },
    { settings: [{ useVirtualEnd: true, extendEndBone: true, endBoneLength: 0 }] },
    { settings: [{ useVirtualEnd: true, extendEndBone: false, endBoneLength: 1 }] },
    { settings: [{ middleBoneName: 'b1' }] },
    { settings: [{ endBoneName: 'b3' }] },
    { bones: { 3: { parent: 3 } } },
  ])('makes no edit for %o', (options) => expect(pose(options).didWrite).toBe(false));
});
