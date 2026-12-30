import { describe, expect, it } from 'vitest';
import { IDENTITY_BASIS } from '../../../godot/math/basis.js';
import { lookingAt, tiltedFrame } from './posture';

function expectBasis(actual: readonly number[], expected: readonly number[]) {
  actual.forEach((element, i) => expect(element).toBeCloseTo(expected[i]!, 6));
}

const ALONG_X = lookingAt({ x: 1, y: 0, z: 0 });

describe('tiltedFrame', () => {
  it('rolls the sampled frame round its own tangent', () => {
    expectBasis(tiltedFrame(ALONG_X, ALONG_X, Math.PI / 2), [0, 0, -1, -1, 0, 0, 0, 1, 0]);
  });

  it('rolls another frame round the tangent of the sampled one', () => {
    expectBasis(tiltedFrame(ALONG_X, IDENTITY_BASIS, Math.PI / 2), [0, 1, 0, 0, 0, 1, 1, 0, 0]);
  });

  it('keeps a frame of tilt zero', () => {
    expectBasis(tiltedFrame(ALONG_X, IDENTITY_BASIS, 0), ALONG_X);
  });
});
