import { describe, expect, it } from 'vitest';
import { IDENTITY_BASIS } from '../../../godot/math/basis.js';
import { lookingAt, tiltedFrame } from './posture';

function expectBasis(actual: readonly number[], expected: readonly number[]) {
  actual.forEach((element, i) => expect(element).toBeCloseTo(expected[i]!, 6));
}

describe('tiltedFrame', () => {
  it('rolls the sampled frame round its own tangent', () => {
    expectBasis(tiltedFrame(IDENTITY_BASIS, IDENTITY_BASIS, Math.PI / 2), [0, 1, 0, -1, 0, 0, 0, 0, 1]);
  });

  it('rolls another frame round the tangent of the sampled one', () => {
    const alongX = lookingAt({ x: 1, y: 0, z: 0 });
    expectBasis(tiltedFrame(IDENTITY_BASIS, alongX, Math.PI / 2), [1, 0, 0, 0, 0, -1, 0, 1, 0]);
  });

  it('keeps a frame of tilt zero', () => {
    expectBasis(tiltedFrame(IDENTITY_BASIS, IDENTITY_BASIS, 0), IDENTITY_BASIS);
  });
});
