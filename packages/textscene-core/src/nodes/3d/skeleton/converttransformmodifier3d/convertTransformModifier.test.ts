import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { constraintRibbon } from '../shared/testing/constraintRibbon';
import { readConvertTransformModifier } from './convertTransformModifier';
import type { ConvertTransformSetting } from './types';

const convert = constraintRibbon<ConvertTransformSetting>(
  'convert-transform-modifier',
  readConvertTransformModifier
);
const position = { applyTransformMode: 0, applyAxis: 0, applyRangeMin: 2, applyRangeMax: 6 };
const scale = { applyTransformMode: 2, applyAxis: 0, applyRangeMax: 3, additive: true };

describe('readConvertTransformModifier', () => {
  const toTen = { ...position, applyRangeMin: 0, applyRangeMax: 10, relative: false };
  it.each([true, false])('applies an identity turn for an invalid axis with relative=%s', (relative) => {
    const rest = {
      ...identityTransform3D(),
      basis_x: { x: 0, y: 0, z: 1 },
      basis_z: { x: -1, y: 0, z: 0 },
    };
    const pose = convert({
      bones: { 4: { rest, rotation: { x: 1, y: 0, z: 0, w: 0 } } },
      settings: [{ applyAxis: 3, relative }],
    });
    expect(pose.poseRotation(4)).toEqual({
      x: 0,
      y: expect.closeTo(relative ? Math.SQRT1_2 : 0, 5),
      z: 0,
      w: expect.closeTo(relative ? Math.SQRT1_2 : 1, 5),
    });
  });
  it.each([position, scale])('skips an invalid component for mode $applyTransformMode', (setting) => {
    const pose = convert({ settings: [{ ...setting, applyAxis: 3 }] });
    expect(pose.didWrite).toBe(false);
  });
  it('keeps a continuous range exactly at the float32 tolerance', () => {
    const pose = convert({
      bones: { 2: { position: { x: 0.000005, y: -0.2, z: 0 } } },
      settings: [{ ...toTen, referenceTransformMode: 0, referenceAxis: 0, referenceRangeMax: 0.00001 }],
    });
    expect(pose.posePosition(4).x).toBe(5);
  });
  it('uses the lower step when the projected roll rounds to zero', () => {
    const pose = convert({
      bones: { 2: { rotation: { x: 0, y: 0, z: 0.0001, w: 1 } } },
      settings: [{ ...toTen, referenceRangeMax: 0 }],
    });
    expect(pose.posePosition(4).x).toBe(0);
    expect(pose.didWrite).toBe(true);
  });
  it('maps an exact positive half turn to the upper position bound', () => {
    const pose = convert({
      bones: { 2: { rotation: { x: 0, y: 0, z: 1, w: 0 } } },
      settings: [{ ...toTen, referenceRangeMax: 3.1415927 }],
    });
    expect(pose.posePosition(4).x).toBe(10);
  });
  it('reverses the turn of b2 on b4 as Godot does', () => {
    const pose = convert();
    expect(pose.poseRotation(4)).toEqual({
      x: 0,
      y: 0,
      z: expect.closeTo(-0.5, 5),
      w: expect.closeTo(0.866025, 5),
    });
    expect(pose.globalPose(5).origin).toEqual({
      x: expect.closeTo(0.34641, 5),
      y: expect.closeTo(-0.3, 5),
      z: 0,
    });
  });
  it('converts the node position in the parent space to a rotation', () => {
    const pose = convert({
      target: { ...identityTransform3D(), origin: { x: 0.5, y: -0.1, z: 0 } },
      settings: [
        {
          referenceType: 1,
          referenceNode: '../../Target',
          referenceTransformMode: 0,
          referenceAxis: 0,
          referenceRangeMax: 1,
        },
      ],
    });
    expect(pose.poseRotation(4)).toEqual({
      x: 0,
      y: 0,
      z: expect.closeTo(-0.060278, 5),
      w: expect.closeTo(0.998182, 5),
    });
  });
  it('maps rotation to additive scale and lets the next setting read it', () => {
    const pose = convert({
      settings: [
        scale,
        {
          ...position,
          referenceTransformMode: 2,
          referenceBoneName: 'b4',
          referenceAxis: 0,
          referenceRangeMax: 4,
          applyBoneName: 'b5',
        },
      ],
    });
    expect(pose.poseScale(4).x).toBeCloseTo(1.999996, 5);
    expect(pose.posePosition(5).x).toBeCloseTo(4, 5);
  });
  it.each([
    [0, 2],
    [1, 2],
    [2, 6],
  ])('steps at equal reference bounds with a value of %d', (x, expected) => {
    const pose = convert({
      bones: { 2: { position: { x, y: 0, z: 0 } } },
      settings: [
        {
          ...position,
          referenceTransformMode: 0,
          referenceAxis: 0,
          referenceRangeMin: 1,
          referenceRangeMax: 1,
        },
      ],
    });
    expect(pose.posePosition(4).x).toBe(expected);
  });
  it.each([{ amount: 0.5 }, { influence: 0.5 }])(
    'clamps a large turn before blending %o',
    ({ amount = 1, influence = 1 }) => {
      const pose = convert({ influence, settings: [{ amount, applyRangeMin: 5, applyRangeMax: 5 }] });
      expect(pose.poseRotation(4).z).toBeCloseTo(Math.SQRT1_2, 5);
    }
  );
  it('clamps a reversed input range and offsets the rest position', () => {
    const pose = convert({
      settings: [{ ...position, applyAxis: 1, referenceRangeMin: 1, referenceRangeMax: 0 }],
    });
    expect(pose.posePosition(4).y).toBeCloseTo(1.8);
  });
  it.each([{ amount: 0 }, { referenceBoneName: 'missing' }, { referenceType: 1, referenceNode: '' }])(
    'skips %o',
    (setting) => {
      expect(convert({ settings: [setting] }).didWrite).toBe(false);
    }
  );

  it('keeps untouched scale axes and replaces a single axis without a base', () => {
    const pose = convert({
      bones: { 4: { scale: { x: 3, y: 4, z: 5 } } },
      settings: [{ ...scale, additive: false, relative: false }],
    });
    expect(pose.poseScale(4)).toEqual({ x: expect.closeTo(1.999996, 5), y: 4, z: 5 });
  });
  it('uses zero for an unknown reference mode', () => {
    expect(convert({ settings: [{ ...position, referenceTransformMode: 8 }] }).posePosition(4).x).toBe(2);
  });
  it('skips an unknown apply mode', () => {
    expect(convert({ settings: [{ applyTransformMode: -1 }] }).didWrite).toBe(false);
  });
});
