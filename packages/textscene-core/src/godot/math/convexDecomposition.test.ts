import { describe, expect, it } from 'vitest';
import { path } from './clipper/path.testkit';
import { decomposeManyPolygonsInConvex } from './convexDecomposition';
import { doubledArea } from './polypartition';

const SQUARE = path('0,0 32,0 32,32 0,32');

describe('decomposeManyPolygonsInConvex', () => {
  it('keeps a convex outline whole', () => {
    expect(decomposeManyPolygonsInConvex([SQUARE], [])).toEqual([SQUARE]);
  });

  it('turns a clockwise outline around', () => {
    expect(decomposeManyPolygonsInConvex([path('0,32 32,32 32,0 0,0')], [])).toEqual([SQUARE]);
  });

  it.each([
    ['keeps', '210.734375,502.265625 216.3671875,503.09375 211.375,502.359375', [0, 1, 2]],
    ['turns', '36.15625,245.7109375 168.5703125,233.6640625 97.640625,240.1171875', [2, 1, 0]],
    ['turns', '155.8515625,379.0625 231.3671875,409.0703125 190.9453125,393.0078125', [2, 1, 0]],
  ])('%s a sliver by the sign of its area in float32', (_, corners, order) => {
    const sliver = path(corners);
    expect(decomposeManyPolygonsInConvex([sliver], [])).toEqual([order.map((corner) => sliver[corner])]);
  });

  it('cuts a concave outline into convex pieces', () => {
    const ell = path('0,0 64,0 64,32 32,32 32,64 0,64');
    expect(decomposeManyPolygonsInConvex([ell], [])).toEqual([
      path('0,0 64,0 64,32 32,32'),
      path('0,64 0,0 32,32 32,64'),
    ]);
  });

  it('cuts around a hole, whichever way it winds', () => {
    const outline = path('0,0 96,0 96,96 0,96');
    const hole = path('32,32 64,32 64,64 32,64');
    const pieces = decomposeManyPolygonsInConvex([outline], [hole]);
    expect(pieces).toHaveLength(4);
    expect(decomposeManyPolygonsInConvex([outline], [[...hole].reverse()])).toHaveLength(4);
  });

  it('joins a hole to the last of two outline corners in equal directions', () => {
    const outline = path('-10,-10 10,-10 10,10 -10,10');
    const hole = path('4,0 -4,4 -4,-4');
    expect(decomposeManyPolygonsInConvex([outline], [hole])[0]).toEqual(path('10,-10 10,10 4,0'));
  });

  it('joins a hole past the holes between it and the outline', () => {
    const holes = [8, 24, 40].map((x) => path(`${x},8 ${x + 8},8 ${x + 8},16 ${x},16`));
    const pieces = decomposeManyPolygonsInConvex([path('0,0 56,0 56,24 0,24')], holes);
    expect(pieces.reduce((area, piece) => area + doubledArea(piece), 0)).toBe(2 * (56 * 24 - 3 * 64));
  });

  it('gives no piece where a hole sees no outline', () => {
    expect(decomposeManyPolygonsInConvex([], [SQUARE])).toEqual([]);
    expect(decomposeManyPolygonsInConvex([SQUARE], [path('40,0 60,0 60,20 40,20')])).toEqual([]);
  });

  it('picks between ears of almost equal angles in float32', () => {
    expect(decomposeManyPolygonsInConvex([path('0,0 48,0 48,32 32,64 16,16 0,32')], [])).toEqual([
      path('16,16 0,32 0,0'),
      path('16,16 0,0 48,0 48,32'),
      path('48,32 32,64 16,16'),
    ]);
  });
});
