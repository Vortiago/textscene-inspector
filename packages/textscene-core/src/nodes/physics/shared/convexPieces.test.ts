import { describe, expect, it } from 'vitest';
import { warningsOf } from '../../../r3f/testing/logWarnings';
import { convexPieces } from './convexPieces';

const at = (x: number, y: number) => ({ x, y });

describe('convexPieces', () => {
  it('gives a convex polygon back as one piece', () => {
    const triangle = Float32Array.of(0, 0, 1, 0, 0, 1);
    expect(convexPieces(triangle, 'Refused')).toEqual([[at(0, 0), at(1, 0), at(0, 1)]]);
  });

  it('gives no piece for two points', () => {
    expect(convexPieces(Float32Array.of(0, 0, 1, 0), 'Refused')).toEqual([]);
  });

  it('gives the same pieces for the same polygon', () => {
    const triangle = Float32Array.of(0, 0, 1, 0, 0, 1);
    expect(convexPieces(triangle, 'Refused')).toBe(convexPieces(triangle, 'Refused'));
  });

  it('cuts a star of 400 points', () => {
    expect(convexPieces(starOf(400), 'Refused').length).toBeGreaterThan(1);
  });

  // 17 million steps, which a file of many such polygons would repeat.
  it('gives no piece, and warns once, for a polygon that takes too long for its points', () => {
    const star = starOf(1000);
    const warnings = warningsOf(() => {
      expect([convexPieces(star, 'Refused'), convexPieces(star, 'Refused')]).toEqual([[], []]);
    });
    expect(warnings).toEqual(['Refused: the convex pieces of 1000 points take too long to find']);
  });
});

function starOf(corners: number): Float32Array {
  const corner = (index: number) => {
    const [angle, radius] = [(index / corners) * 2 * Math.PI, index % 2 ? 1 : 2];
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  };
  return Float32Array.from(Array.from({ length: corners }, (_, index) => corner(index)).flat());
}
