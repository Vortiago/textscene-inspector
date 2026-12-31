import { describe, expect, it } from 'vitest';
import { polygonPrisms } from './polygonPrisms';

const flat = (...xy: number[]) => Float32Array.from(xy);

/** The x and y of each corner of a prism, which Godot stores once per side. */
const cornersOf = (prism: Float32Array) =>
  Array.from({ length: prism.length / 6 }, (_, corner) => [prism[corner * 6], prism[corner * 6 + 1]].join());

const L_SHAPE = flat(-1, -1, 1, -1, 1, 0, 0, 0, 0, 1, -1, 1);

const SCENE = {};

// The corners are what Godot 4.6.3 printed for the shapes of the same polygon.

describe('polygonPrisms', () => {
  it.each([
    ['an L', L_SHAPE, ['-1,-1 1,-1 1,0 0,0', '-1,1 -1,-1 0,0 0,1']],
    [
      'a clockwise L',
      flat(-1, 1, 0, 1, 0, 0, 1, 0, 1, -1, -1, -1),
      ['-1,-1 1,-1 1,0 0,0', '-1,1 -1,-1 0,0 0,1'],
    ],
    [
      'a clockwise star',
      flat(1, -1, 0, -4, -1, -1, -4, 0, -1, 1, 0, 4, 1, 1, 4, 0),
      ['-1,-1 1,-1 4,0 1,1 -1,1 -4,0', '1,1 0,4 -1,1', '-1,-1 0,-4 1,-1'],
    ],
    ['a quad that crosses itself', flat(-1, -1, 1, 1, 1, -1, -1, 1), ['-1,1 -1,-1 1,1', '-1,1 1,1 1,-1']],
    ['three corners on a line', flat(0, 0, 1, 0, 2, 0), ['0,0 1,0 2,0']],
    ['two corners', flat(0, 0, 1, 0), []],
    ['no corner', flat(), []],
  ])('cuts %s into the convex pieces of Godot', (_name, polygon, pieces) => {
    expect(polygonPrisms(polygon, 1, SCENE).map((prism) => cornersOf(prism).join(' '))).toEqual(pieces);
  });

  it.each([
    [1, 0.5],
    [-3, -1.5],
    [0, 0],
  ])('puts a depth of %d at both sides of the polygon', (depth, front) => {
    const [prism] = polygonPrisms(L_SHAPE, depth, SCENE);
    expect([prism![2]! + 0, prism![5]! + 0]).toEqual([front, 0 - front]);
  });

  it('holds the prisms of equal polygons for each depth', () => {
    const [first, again, deeper] = [1, 1, 2].map((depth) => polygonPrisms(L_SHAPE.slice(), depth, SCENE));
    expect(again).toBe(first);
    expect(deeper).not.toBe(first);
  });
});
