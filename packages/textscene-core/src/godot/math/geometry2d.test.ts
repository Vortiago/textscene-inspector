import { describe, expect, it } from 'vitest';
import {
  closestPointToSegment,
  convexHull,
  isNearSegment,
  isPointInPolygon,
  segmentIntersection,
} from './geometry2d';

const SQUARE = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 0, y: 10 },
];

describe('segmentIntersection', () => {
  it('finds where two crossing segments meet', () => {
    expect(segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toEqual({
      x: 5,
      y: 5,
    });
  });

  it('answers null for parallel segments', () => {
    expect(segmentIntersection({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 1 }, { x: 10, y: 1 })).toBeNull();
  });

  it('answers null for a zero-length first segment', () => {
    expect(segmentIntersection({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 0, y: 0 }, { x: 2, y: 2 })).toBeNull();
  });
});

describe('closestPointToSegment', () => {
  it('drops a point onto the segment between its ends', () => {
    expect(closestPointToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({ x: 5, y: 0 });
  });

  it('answers the nearer end for a point past it', () => {
    expect(closestPointToSegment({ x: 14, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toEqual({ x: 10, y: 0 });
  });

  it('answers the first point of a segment of no length', () => {
    expect(closestPointToSegment({ x: 4, y: 4 }, { x: 1, y: 1 }, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
  });
});

describe('isNearSegment', () => {
  it('accepts a point at the distance', () => {
    expect(isNearSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }, 3)).toBe(true);
  });

  it('refuses a point past the distance', () => {
    expect(isNearSegment({ x: 5, y: 3.5 }, { x: 0, y: 0 }, { x: 10, y: 0 }, 3)).toBe(false);
  });

  it('measures past an end from that end', () => {
    expect(isNearSegment({ x: 13, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, 3)).toBe(true);
  });
});

describe('isPointInPolygon', () => {
  it('finds a point inside a square', () => {
    expect(isPointInPolygon({ x: 5, y: 5 }, SQUARE)).toBe(true);
  });

  it('refuses a point outside a square', () => {
    expect(isPointInPolygon({ x: 15, y: 5 }, SQUARE)).toBe(false);
  });

  it('refuses every point of a polygon under three vertices', () => {
    expect(isPointInPolygon({ x: 0, y: 0 }, SQUARE.slice(0, 2))).toBe(false);
  });

  it('refuses a point in the notch of a concave polygon', () => {
    const notched = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 5, y: 2 },
      { x: 0, y: 10 },
    ];
    expect(isPointInPolygon({ x: 5, y: 8 }, notched)).toBe(false);
  });
});

describe('convexHull', () => {
  it('gives the corners counter-clockwise and closed, without an inner point', () => {
    const [a, b, c, d] = SQUARE;
    expect(convexHull([{ x: 5, y: 5 }, c!, a!, d!, b!])).toEqual([a, b, c, d, a]);
  });

  it('drops a point on an edge', () => {
    const [a, b, c, d] = SQUARE;
    expect(convexHull([...SQUARE, { x: 5, y: 0 }, { x: 10, y: 5 }])).toEqual([a, b, c, d, a]);
  });

  it('gives the two ends of collinear points, closed', () => {
    expect(convexHull([1, 0, 2].map((x) => ({ x, y: x })))).toEqual([0, 2, 0].map((x) => ({ x, y: x })));
  });

  it('gives nothing for no point', () => {
    expect(convexHull([])).toEqual([]);
  });
});
