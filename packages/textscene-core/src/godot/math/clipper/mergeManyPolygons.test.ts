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
};

/** Paths in steps of the 1/128 px grid. None has a hole. */
const CASES_ON_GRID = {
  'two edges that cross outside the scanlines': {
    polygons: ['19,22 20,4 18,18 4,3 17,8 8,6'],
    outlines: ['19,22 9,8 18,18 20,4', '17,8 8,6 4,3'],
  },
  'two steep edges that cross outside the scanlines': {
    polygons: ['20,5 23,7 21,16', '18,12 13,21 12,2 5,4 16,17 22,1'],
    outlines: ['15,16 13,21 12,12', '20,5 23,7 21,16 20,6 22,1', '12,12 5,4 12,2'],
  },
  'crossings that the scanline finds out of order': {
    polygons: ['-1024,-3584 -3584,4096 -5120,0', '1536,1024 -2560,-3584 -4096,-4096'],
    outlines: [
      '-1607,-1833 -3584,4096 -5120,0 -2302,-2465',
      '1536,1024 -1607,-1833 -1442,-2327',
      '-1442,-2327 -1888,-2828 -1024,-3584',
      '-2560,-3584 -1888,-2828 -2302,-2465 -4096,-4096',
    ],
  },
  'an outline that crosses two edges in a row': {
    polygons: ['15,14 0,6 3,22 4,8 10,20'],
    outlines: ['15,14 10,20 4,8 3,22 0,6'],
  },
  'an outline of almost no area': {
    polygons: ['15,4 15,0 23,14', '13,4 0,5 16,17 17,3', '3,13 21,4 9,6 12,14 16,1'],
    outlines: ['16,17 7,10 3,13 6,9 0,5 13,4 15,1', '23,14 16,6 18,5'],
  },
  'a loop that winds against its outline': {
    polygons: ['17,14 20,2 9,18 12,15 3,12', '2,8 14,13 11,2 1,16 16,8'],
    outlines: ['6,13 1,16 3,12', '12,13 6,13', '20,2 17,14 9,11 3,12 5,9 2,8 7,8 11,2 13,8 16,8'],
  },
  'a hole one step wide': {
    polygons: ['5,15 2,15 10,21 4,14'],
    outlines: ['10,21 2,15 4,15'],
  },
  'horizontal edges that cut an outline in two': {
    polygons: ['7,11 22,5 0,4 23,14 22,8', '4,1 2,5 4,13 9,8', '16,18 3,17 17,21', '16,13 5,9 22,9'],
    outlines: [
      '16,18 17,21 3,17',
      '23,14 17,11 22,9 17,9 22,8',
      '8,9 11,9',
      '17,11 16,13 7,9 4,13 2,4 4,1 6,4 22,5 12,9',
    ],
  },
  'an edge that crosses another before its start': {
    polygons: ['11,7 19,6 14,10 11,22 7,18 16,13'],
    outlines: ['11,22 7,18 12,14', '16,13 12,14 14,10', '14,10 11,7 19,6'],
  },
  'a corner that the drop of its neighbour moves off the line': {
    polygons: ['21,17 19,17 12,23 15,16'],
    outlines: ['19,17 12,23 15,16'],
  },
  'a horizontal edge that goes on past a corner': {
    polygons: ['19,0 6,1 3,0 8,0'],
    outlines: ['8,0 19,0'],
  },
  'a horizontal edge that turns back': {
    polygons: ['32,8 0,8 24,8 8,0 16,8'],
    outlines: ['24,8 16,8 8,0'],
  },
  'an edge that starts on the line of a shorter one': {
    polygons: ['32,32 8,24 0,0 24,24 16,0 8,8'],
    outlines: ['32,32 8,24 0,0', '24,24 8,8 16,0'],
  },
  'an edge that starts on the line of a shorter one of another polygon': {
    polygons: ['80,0 120,40 120,120', '120,80 120,0 80,40'],
    outlines: ['120,80 120,120 100,60', '120,40 100,20 120,0', '100,60 80,40 90,30', '100,20 90,30 80,0'],
  },
  'an edge that starts on the line of a longer one': {
    polygons: ['120,120 0,0 80,40 120,120 80,80 0,80'],
    outlines: ['80,80 120,120 0,80', '80,40 120,120 0,0'],
  },
  'an edge that leaves the line of a longer one': {
    polygons: ['0,3 0,4 2,2 3,17 0,2'],
    outlines: ['0,3 0,4', '2,2 3,17 0,3'],
  },
  'two edges of one line that start at the same corner': {
    polygons: ['40,40 120,80 40,40 0,120 80,0 120,80'],
    outlines: ['120,80 50,45 0,120 40,40 50,45 80,0'],
  },
  'two edges of one line whose polygons turn away': {
    polygons: ['24,0 0,24 32,16 0,24 8,0 32,24'],
    outlines: ['16,8 0,24 8,0', '32,24 16,8 24,0'],
  },
  'two edges of one line whose polygons turn in': {
    polygons: ['32,16 32,32 16,16 32,32 8,8 8,24'],
    outlines: ['32,32 20,20 32,16', '20,20 8,24 8,8'],
  },
  'an edge that starts between two joined ones': {
    polygons: ['8,0 24,32 16,16 24,24 24,32 16,16', '24,32 24,0 16,16'],
    outlines: ['24,24 16,16 24,0'],
  },
  'an edge just too far from the one on its left to join': {
    polygons: ['6,17 3,9 3,14 2,9'],
    outlines: ['6,17 3,11 3,9', '3,11 3,14 2,9'],
  },
  'an edge just near enough to the one on its left to join': {
    polygons: ['17,1 6,9 12,1 1,19'],
    outlines: ['1,19 8,7 17,1'],
  },
  'a sliver whose edges join': {
    polygons: ['7,14 6,19 6,16'],
    outlines: [],
  },
  'a sliver whose edges stay apart': {
    polygons: ['2,1 9,5 6,4'],
    outlines: ['9,5 6,4 2,1'],
  },
  'a horizontal edge that goes left': {
    polygons: ['8,16 16,32 24,32 16,0 32,32'],
    outlines: ['22,25 24,32 16,32 8,16', '32,32 22,25 16,0'],
  },
  'a polygon that names its first corner twice': {
    polygons: ['19,3 12,6 9,22 19,3'],
    outlines: ['9,22 12,6 19,3'],
  },
};

const gridPath = (text: string) => path(text).map(({ x, y }) => ({ x: x / 128, y: y / 128 }));

describe('mergeManyPolygons', () => {
  it.each(Object.entries(CASES))('merges %s as Godot does', (_name, { polygons, outlines, holes = [] }) => {
    expect(mergeManyPolygons(polygons)).toEqual({ outlines, holes });
  });

  it.each(Object.entries(CASES_ON_GRID))('merges %s as Clipper2 does', (_name, { polygons, outlines }) => {
    expect(mergeManyPolygons(polygons.map(gridPath))).toEqual({
      outlines: outlines.map(gridPath),
      holes: [],
    });
  });

  it('rounds half a grid step away from zero, also below it', () => {
    const { outlines } = mergeManyPolygons([path('-0.01171875,0 32,0 32,32')]);
    expect(outlines[0]).toContainEqual({ x: -0.015625, y: 0 });
  });

  it.each([
    ['a coordinate past the largest one of Clipper2', '0,0 1e30,0 32,32'],
    ['a coordinate that is not a number', '0,0 NaN,0 32,32'],
  ])('merges nothing for %s', (_name, polygon) => {
    expect(mergeManyPolygons([square(0, 0), path(polygon)])).toEqual({ outlines: [], holes: [] });
  });
});
