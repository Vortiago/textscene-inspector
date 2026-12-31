import { describe, expect, it } from 'vitest';
import { warningsOf } from '../../../r3f/testing/logWarnings';
import { convexPieces } from './convexPieces';
import { combOf } from './SpentScene.testkit';

const at = (x: number, y: number) => ({ x, y });

const triangleOf = () => Float32Array.of(0, 0, 1, 0, 0, 1);
const TRIANGLE_PIECES = [[at(0, 0), at(1, 0), at(0, 1)]];

describe('convexPieces', () => {
  it('gives a convex polygon back as one piece', () => {
    expect(convexPieces(triangleOf(), {}, 'Refused')).toEqual(TRIANGLE_PIECES);
  });

  it('gives no piece for two points', () => {
    expect(convexPieces(Float32Array.of(0, 0, 1, 0), {}, 'Refused')).toEqual([]);
  });

  it('gives no piece, and warns once, for a polygon that takes too long', () => {
    const comb = combOf();
    const warnings = warningsOf(() => {
      expect([convexPieces(comb, {}, 'Refused'), convexPieces(comb, {}, 'Refused')]).toEqual([[], []]);
    });
    expect(warnings).toEqual([
      'Refused: the scene has no time left to cut its 8002 points into convex pieces',
    ]);
  });

  it('shares the work between the polygons of one scene, and cuts each once', () => {
    const scene = {};
    const first = triangleOf();
    warningsOf(() => {
      convexPieces(first, scene, 'Refused');
      convexPieces(combOf(), scene, 'Refused');
      expect(convexPieces(first, scene, 'Refused')).toEqual(TRIANGLE_PIECES);
      expect(convexPieces(triangleOf(), scene, 'Refused')).toEqual([]);
      expect(convexPieces(triangleOf(), {}, 'Refused')).toEqual(TRIANGLE_PIECES);
    });
  });
});
