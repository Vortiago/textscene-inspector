import { describe, expect, it } from 'vitest';
import { path } from './clipper/path.testkit';
import { decomposeManyPolygonsInConvex } from './convexDecomposition';

const SQUARE = path('0,0 32,0 32,32 0,32');

describe('decomposeManyPolygonsInConvex', () => {
  it('keeps a convex outline whole', () => {
    expect(decomposeManyPolygonsInConvex([SQUARE], [])).toEqual([SQUARE]);
  });

  it('turns a clockwise outline around', () => {
    expect(decomposeManyPolygonsInConvex([path('0,32 32,32 32,0 0,0')], [])).toEqual([SQUARE]);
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

  it('gives no piece where a hole sees no outline', () => {
    expect(decomposeManyPolygonsInConvex([], [SQUARE])).toEqual([]);
  });
});
