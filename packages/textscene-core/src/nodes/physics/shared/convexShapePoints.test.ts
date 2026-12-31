import { describe, expect, it } from 'vitest';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';
import { convexShapePoints } from './convexShapePoints';

describe('convexShapePoints', () => {
  const convex = (data: Record<string, string>): Shape3DResource => ({ type: 'ConvexPolygonShape3D', data });
  const point = { points: 'PackedVector3Array(1, 2, 3)' };

  it('decodes the points of the shape', () => {
    expect(convexShapePoints(convex(point))).toEqual(Float32Array.of(1, 2, 3));
  });

  it('gives the same array for the same shape', () => {
    const shape = convex(point);
    expect(convexShapePoints(shape)).toBe(convexShapePoints(shape));
  });

  it('gives no point for a shape that stores none', () => {
    expect(convexShapePoints(convex({}))).toEqual(new Float32Array());
  });
});
