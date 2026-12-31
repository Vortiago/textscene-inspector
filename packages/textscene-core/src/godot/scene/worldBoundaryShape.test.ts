import { describe, expect, it } from 'vitest';
import type { Vector3 } from '../math/vector';
import { worldBoundarySquare } from './worldBoundaryShape';

function expectCorners(drawn: readonly Vector3[], corners: readonly [number, number, number][]) {
  expect(drawn).toHaveLength(corners.length);
  corners.forEach(([x, y, z], index) => {
    expect(drawn[index]!.x).toBeCloseTo(x, 5);
    expect(drawn[index]!.y).toBeCloseTo(y, 5);
    expect(drawn[index]!.z).toBeCloseTo(z, 5);
  });
}

describe('worldBoundarySquare', () => {
  it('spans twenty metres about the plane, clockwise seen from the normal', () => {
    expectCorners(worldBoundarySquare({ normal: { x: 0, y: 1, z: 0 }, d: 2 }), [
      [10, 2, -10],
      [10, 2, 10],
      [-10, 2, 10],
      [-10, 2, -10],
    ]);
  });

  it('seeds its sides from the y axis for a normal along the x axis', () => {
    expectCorners(worldBoundarySquare({ normal: { x: 1, y: 0, z: 0 }, d: 0 }), [
      [0, 10, 10],
      [0, 10, -10],
      [0, -10, -10],
      [0, -10, 10],
    ]);
  });

  it('collapses to a line for a zero normal', () => {
    expectCorners(worldBoundarySquare({ normal: { x: 0, y: 0, z: 0 }, d: 0 }), [
      [10, 0, 0],
      [10, 0, 0],
      [-10, 0, 0],
      [-10, 0, 0],
    ]);
  });
});
