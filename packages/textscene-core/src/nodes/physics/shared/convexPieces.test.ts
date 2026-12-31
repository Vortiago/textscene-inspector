import { describe, expect, it } from 'vitest';
import { warningsOf } from '../../../r3f/testing/logWarnings';
import { convexPieces } from './convexPieces';
import { combOf, spendWorkOf } from './SpentScene.testkit';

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
    const [comb, scene] = [combOf(), {}];
    const warnings = warningsOf(() => {
      expect([convexPieces(comb, scene, 'Refused'), convexPieces(comb, scene, 'Refused')]).toEqual([[], []]);
    });
    expect(warnings).toEqual(['Refused: cutting its 8002 points into convex pieces passes a work limit']);
  });

  it('leaves work for the other polygons after one that takes too long', () => {
    const scene = {};
    warningsOf(() => convexPieces(combOf(), scene, 'Refused'));
    expect(convexPieces(triangleOf(), scene, 'Refused')).toEqual(TRIANGLE_PIECES);
  });

  it('shares the work between the polygons of one scene', () => {
    const scene = {};
    spendWorkOf(scene);
    warningsOf(() => expect(convexPieces(triangleOf(), scene, 'Refused')).toEqual([]));
  });

  it('cuts a polygon that one scene refused in another', () => {
    const [scene, triangle] = [{}, triangleOf()];
    spendWorkOf(scene);
    warningsOf(() => convexPieces(triangle, scene, 'Refused'));
    expect(convexPieces(triangle, {}, 'Refused')).toEqual(TRIANGLE_PIECES);
  });

  it('cuts equal polygons of one scene once', () => {
    const scene = {};
    const first = convexPieces(triangleOf(), scene, 'Refused');
    spendWorkOf(scene);
    expect(convexPieces(triangleOf(), scene, 'Refused')).toBe(first);
  });

  it('warns of no empty polygon in a scene with no work left', () => {
    const scene = {};
    spendWorkOf(scene);
    expect(warningsOf(() => convexPieces(new Float32Array(), scene, 'Refused'))).toEqual([]);
  });
});
