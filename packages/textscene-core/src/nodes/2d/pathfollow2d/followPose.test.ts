import { describe, expect, it } from 'vitest';
import { CURVE_2D, tessellateCurve2D } from '../../../resources/curves/curve2d';
import { decodedCurve } from '../../../resources/curves/shared/curveKind.testkit';
import { followPose } from './followPose';
import type { PathFollow2DProperties } from './types';

const DOWNWARD = tessellateCurve2D(
  decodedCurve(CURVE_2D, { _data: '{"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,0,100)}' })
);
const FOLLOWER = {
  progress: 40,
  h_offset: 0,
  v_offset: 0,
  rotates: true,
  rotation: 0.25,
} as PathFollow2DProperties;

describe('followPose', () => {
  it('turns a rotating follower to the tangent and offsets along it (path_2d.cpp:321-325)', () => {
    const pose = followPose(DOWNWARD, { ...FOLLOWER, h_offset: 10 })!;
    expect(pose.rotation).toBeCloseTo(Math.PI / 2);
    expect(pose.position.x).toBeCloseTo(0);
    expect(pose.position.y).toBeCloseTo(50);
  });

  it('keeps the authored rotation and offsets on the axes when it does not rotate', () => {
    expect(followPose(DOWNWARD, { ...FOLLOWER, rotates: false, h_offset: 10 })).toEqual({
      position: { x: 10, y: 40 },
      rotation: 0.25,
    });
  });

  it('places nothing with no curve to follow', () => {
    expect(followPose(null, FOLLOWER)).toBeNull();
  });
});
