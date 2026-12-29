import { describe, expect, it } from 'vitest';
import type { Vector2 } from '../vector';
import { mergeManyPolygons } from './mergeManyPolygons';
import { path } from './path.testkit';

const square = (x: number, y: number, size = 32): Vector2[] => [
  { x, y },
  { x: x + size, y },
  { x: x + size, y: y + size },
  { x, y: y + size },
];
const cells = (text: string): Vector2[][] => path(text).map(({ x, y }) => square(x * 32, y * 32));
const diamond = (x: number, y: number): Vector2[] =>
  path('0.3,-23.7 21.9,1.1 -2.2,24.6 -23.1,-0.4').map((corner) => ({
    x: corner.x + x,
    y: corner.y + y,
  }));

interface MergeCase {
  polygons: Vector2[][];
  outlines: Vector2[][];
  holes?: Vector2[][];
}

const UNIT_SQUARE = path('32,32 0,32 0,0 32,0');

/** Each expected corner comes from the Clipper2 that Godot 4.6.3 compiles in, called as Godot calls it. */
const CASES: Record<string, MergeCase> = {
  'one square': { polygons: [square(0, 0)], outlines: [UNIT_SQUARE] },
  'two squares that share an edge': {
    polygons: cells('0,0 1,0'),
    outlines: [path('64,0 64,32 0,32 0,0')],
  },
  'an L of three squares': {
    polygons: cells('0,0 0,1 1,1'),
    outlines: [path('64,32 64,64 0,64 0,0 32,0 32,32')],
  },
  'a ring of eight squares': {
    polygons: cells('0,0 1,0 2,0 0,1 2,1 0,2 1,2 2,2'),
    outlines: [path('96,96 0,96 0,0 96,0')],
    holes: [path('64,64 64,32 32,32 32,64')],
  },
  'a block with two holes': {
    polygons: cells('0,0 1,0 2,0 3,0 4,0 0,1 2,1 4,1 0,2 1,2 2,2 3,2 4,2'),
    outlines: [path('160,96 0,96 0,0 160,0')],
    holes: [path('64,64 64,32 32,32 32,64'), path('96,64 128,64 128,32 96,32')],
  },
  'two triangles that share a slope': {
    polygons: [path('0,32 32,0 32,32'), path('0,32 0,0 32,0')],
    outlines: [path('32,0 32,32 0,32 0,0')],
  },
  'a slope beside its mirror image': {
    polygons: [path('0,16 32,0 32,16'), path('64,16 32,0 32,16')],
    outlines: [path('64,16 0,16 32,0')],
  },
  'two squares that touch at a corner': {
    polygons: cells('0,0 1,1'),
    outlines: [path('64,64 32,64 32,32 64,32'), UNIT_SQUARE],
  },
  'two squares that share a part of an edge': {
    polygons: [square(0, 0), square(32, 16)],
    outlines: [path('32,16 64,16 64,48 32,48 32,32 0,32 0,0 32,0')],
  },
  'a square inside another': {
    polygons: [square(0, 0, 64), square(16, 16)],
    outlines: [path('64,64 0,64 0,0 64,0')],
  },
  'a square inside another, wound the other way': {
    polygons: [square(0, 0, 64), square(16, 16).reverse()],
    outlines: [path('64,64 0,64 0,0 64,0')],
    holes: [path('16,48 48,48 48,16 16,16')],
  },
  'a polygon that crosses itself': {
    polygons: [path('0,0 32,32 32,0 0,32')],
    outlines: [path('16,16 0,32 0,0'), path('32,32 16,16 32,0')],
  },
  'a polygon with a spike': {
    polygons: [path('0,0 32,0 32,32 48,32 0,32')],
    outlines: [UNIT_SQUARE],
  },
  'the same square twice': { polygons: cells('0,0 0,0'), outlines: [UNIT_SQUARE] },
  'a corner less than 0.01 px off a line': {
    polygons: [path('0,0 16,0.0078125 32,0 32,32 0,32')],
    outlines: [UNIT_SQUARE],
  },
  'negative coordinates between two grid steps': {
    polygons: [path('-10.004,-10.004 5.004,-10.012 5.012,5.004')],
    outlines: [path('5.015625,5.0078125 -10.0078125,-10.0078125 5.0078125,-10.015625')],
  },
  'four diamonds that overlap': {
    polygons: [diamond(0, 0), diamond(32, 0), diamond(0, 32), diamond(32, 32)],
    outlines: [
      path(
        '53.8984375,1.1015625 38.8203125,15.7890625 53.8984375,33.1015625 29.796875,56.6015625 ' +
          '15.421875,39.40625 -2.203125,56.6015625 -23.1015625,31.6015625 -8.5,17.0625 ' +
          '-23.1015625,-0.3984375 0.296875,-23.703125 15.15625,-6.6328125 32.296875,-23.703125'
      ),
    ],
    holes: [path('6.8203125,15.7890625 15.15625,25.359375 23.4921875,17.0625 15.421875,7.40625')],
  },
  'coordinates near 10,000 px': {
    polygons: [diamond(10_000, 9990), diamond(10_032, 9990)],
    outlines: [
      path(
        '10053.8984375,9991.1015625 10029.796875,10014.6015625 10015.421875,9997.40625 ' +
          '9997.796875,10014.6015625 9976.8984375,9989.6015625 10000.296875,9966.296875 ' +
          '10015.15625,9983.359375 10032.296875,9966.296875'
      ),
    ],
  },
  'a polygon of no area': { polygons: [path('0,0 32,0 16,0')], outlines: [] },
  'a polygon of two corners': { polygons: [path('0,0 32,0')], outlines: [] },
  'no polygon': { polygons: [], outlines: [] },
  'a coordinate that is not a number': {
    polygons: [square(0, 0), path('0,0 NaN,0 32,32')],
    outlines: [],
  },
  'a coordinate past the largest one of Clipper2': {
    polygons: [square(0, 0), path('0,0 1e30,0 32,32')],
    outlines: [],
  },
};

describe('mergeManyPolygons', () => {
  it.each(Object.entries(CASES))('merges %s as Godot does', (_name, { polygons, outlines, holes = [] }) => {
    expect(mergeManyPolygons(polygons)).toEqual({ outlines, holes });
  });
});
