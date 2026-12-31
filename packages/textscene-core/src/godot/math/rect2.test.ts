import { describe, expect, it } from 'vitest';
import {
  rect2Corners,
  rect2ExpandTo,
  rect2Equals,
  rect2HasPoint,
  rect2FromCornersInto,
  rect2Grow,
  rect2Intersection,
  rect2Intersects,
  rect2SetInto,
  rect2Merge,
  rect2MergeInto,
  rect2IntersectionInto,
  rect2Touches,
  storedRect,
} from './rect2';

const SQUARE = { x: 0, y: 0, w: 10, h: 10 };

describe('rect2Corners', () => {
  it('goes round from the position, along x first', () => {
    expect(rect2Corners({ x: 1, y: 2, w: 10, h: 20 })).toEqual([
      { x: 1, y: 2 },
      { x: 11, y: 2 },
      { x: 11, y: 22 },
      { x: 1, y: 22 },
    ]);
  });

  it('keeps the position first for a negative size (edge case)', () => {
    expect(rect2Corners({ x: 0, y: 0, w: -5, h: -4 })).toEqual([
      { x: 0, y: 0 },
      { x: -5, y: 0 },
      { x: -5, y: -4 },
      { x: 0, y: -4 },
    ]);
  });

  it('gives one point four times for an empty rect (edge case)', () => {
    expect(rect2Corners({ x: 3, y: 4, w: 0, h: 0 })).toEqual(Array(4).fill({ x: 3, y: 4 }));
  });
});

describe('storedRect', () => {
  it('keeps a rect that single precision holds', () => {
    expect(storedRect({ x: 0.5, y: -3, w: 10, h: 0.25 })).toEqual({ x: 0.5, y: -3, w: 10, h: 0.25 });
  });

  it('rounds each component to single precision', () => {
    const tenth = Math.fround(0.1);
    expect(storedRect({ x: 0.1, y: 0.1, w: 0.1, h: 0.1 })).toEqual({
      x: tenth,
      y: tenth,
      w: tenth,
      h: tenth,
    });
  });

  it('keeps the infinities of an empty bounding box', () => {
    const inverted = { x: Infinity, y: Infinity, w: -Infinity, h: -Infinity };
    expect(storedRect(inverted)).toEqual(inverted);
  });
});

describe('rect2HasPoint', () => {
  const rect = { x: 0, y: 0, w: 10, h: 5 };

  it('holds a point inside', () => {
    expect(rect2HasPoint(rect, 5, 2)).toBe(true);
  });

  it('holds a point on the near edges', () => {
    expect(rect2HasPoint(rect, 0, 0)).toBe(true);
  });

  it('refuses a point on the far edges', () => {
    expect(rect2HasPoint(rect, 10, 2)).toBe(false);
    expect(rect2HasPoint(rect, 5, 5)).toBe(false);
  });
});

describe('rect2Equals', () => {
  const rect = { x: 1, y: 2, w: 3, h: 4 };

  it('holds for two rects of the same numbers', () => {
    expect(rect2Equals(rect, { ...rect })).toBe(true);
  });

  it.each(['x', 'y', 'w', 'h'] as const)('fails where only %s differs', (key) => {
    expect(rect2Equals(rect, { ...rect, [key]: 9 })).toBe(false);
  });

  it('takes -0 as 0', () => {
    expect(rect2Equals({ ...rect, x: 0 }, { ...rect, x: -0 })).toBe(true);
  });
});

describe('rect2Intersects', () => {
  it('is true for rects that overlap', () => {
    expect(rect2Intersects(SQUARE, { x: 5, y: 5, w: 10, h: 10 })).toBe(true);
  });

  it('is false for rects that only touch, as borders do not count', () => {
    expect(rect2Intersects(SQUARE, { x: 10, y: 0, w: 5, h: 5 })).toBe(false);
    expect(rect2Intersects(SQUARE, { x: 0, y: -5, w: 5, h: 5 })).toBe(false);
  });

  it('is false for an inverted rect, which an empty bounding box gives', () => {
    const empty = { x: Infinity, y: Infinity, w: -Infinity, h: -Infinity };
    expect(rect2Intersects(SQUARE, empty)).toBe(false);
    expect(rect2Intersects(empty, SQUARE)).toBe(false);
  });
});

describe('rect2Intersection', () => {
  it('returns the overlap', () => {
    expect(rect2Intersection(SQUARE, { x: 4, y: 2, w: 10, h: 3 })).toEqual({ x: 4, y: 2, w: 6, h: 3 });
  });

  it('returns the all-zero rect for rects that only touch', () => {
    expect(rect2Intersection(SQUARE, { x: 10, y: 0, w: 5, h: 5 })).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('returns the all-zero rect for rects that miss', () => {
    expect(rect2Intersection(SQUARE, { x: 50, y: 50, w: 10, h: 10 })).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it('returns the inner rect when one holds the other', () => {
    const inner = { x: 2, y: 3, w: 4, h: 5 };
    expect(rect2Intersection(SQUARE, inner)).toEqual(inner);
  });
});

describe('rect2Merge', () => {
  it('returns the smallest rect that holds both', () => {
    expect(rect2Merge(SQUARE, { x: 20, y: -5, w: 5, h: 5 })).toEqual({ x: 0, y: -5, w: 25, h: 15 });
  });

  it('returns the outer rect when one holds the other', () => {
    expect(rect2Merge(SQUARE, { x: 2, y: 3, w: 4, h: 5 })).toEqual(SQUARE);
  });
});

describe('rect2IntersectionInto', () => {
  it('writes the overlap into out', () => {
    const out = { x: 9, y: 9, w: 9, h: 9 };
    expect(rect2IntersectionInto(out, { x: 0, y: 0, w: 10, h: 10 }, { x: 4, y: 6, w: 20, h: 2 })).toBe(out);
    expect(out).toEqual({ x: 4, y: 6, w: 6, h: 2 });
  });

  it('writes the zero rect for rects that miss', () => {
    const out = { x: 9, y: 9, w: 9, h: 9 };
    rect2IntersectionInto(out, { x: 0, y: 0, w: 1, h: 1 }, { x: 5, y: 5, w: 1, h: 1 });
    expect(out).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });

  it.each(['a', 'b'])('writes over the rect it reads (edge: out is %s)', (name) => {
    const into = { x: 0, y: 0, w: 10, h: 10 };
    const other = { x: 4, y: 6, w: 20, h: 2 };
    rect2IntersectionInto(into, name === 'a' ? into : other, name === 'a' ? other : into);
    expect(into).toEqual({ x: 4, y: 6, w: 6, h: 2 });
  });
});

describe('rect2MergeInto', () => {
  it('writes the merge into a separate rect', () => {
    const out = { x: 0, y: 0, w: 0, h: 0 };
    expect(rect2MergeInto(out, SQUARE, { x: 20, y: -5, w: 5, h: 5 })).toBe(out);
    expect(out).toEqual({ x: 0, y: -5, w: 25, h: 15 });
  });

  it('takes a zero-size rect as a point it must reach (edge case)', () => {
    const out = { x: 0, y: 0, w: 0, h: 0 };
    rect2MergeInto(out, SQUARE, { x: 30, y: 2, w: 0, h: 0 });
    expect(out).toEqual({ x: 0, y: 0, w: 30, h: 10 });
  });

  it('writes the merge into its first input', () => {
    const into = { ...SQUARE };
    expect(rect2MergeInto(into, into, { x: 20, y: -5, w: 5, h: 5 })).toBe(into);
    expect(into).toEqual({ x: 0, y: -5, w: 25, h: 15 });
  });

  it('writes the merge into its second input', () => {
    const into = { x: 20, y: -5, w: 5, h: 5 };
    expect(rect2MergeInto(into, SQUARE, into)).toBe(into);
    expect(into).toEqual({ x: 0, y: -5, w: 25, h: 15 });
  });
});

describe('rect2Touches', () => {
  it('is true for rects that only touch, as borders count', () => {
    expect(rect2Touches(SQUARE, { x: 10, y: 0, w: 5, h: 5 })).toBe(true);
  });

  it('is false for rects apart', () => {
    expect(rect2Touches(SQUARE, { x: 10.5, y: 0, w: 5, h: 5 })).toBe(false);
  });
});

describe('rect2Grow', () => {
  it('moves each edge out by the amount', () => {
    expect(rect2Grow({ x: 4, y: 6, w: 10, h: 2 }, 3)).toEqual({ x: 1, y: 3, w: 16, h: 8 });
  });
});

describe('rect2SetInto', () => {
  it('writes each value into the rect it answers', () => {
    const rect = { x: 0, y: 0, w: 0, h: 0 };
    expect(rect2SetInto(rect, 1.5, -2, 3.25, 4)).toBe(rect);
    expect(rect).toEqual({ x: 1.5, y: -2, w: 3.25, h: 4 });
  });

  it('writes a negative zero over a zero', () => {
    const rect = rect2SetInto({ x: 0, y: 0, w: 0, h: 0 }, -0, 0, 0, 0);
    expect(Object.is(rect.x, -0)).toBe(true);
  });

  it('leaves a value that already holds unwritten', () => {
    const rect = Object.defineProperty({ x: 0, y: 1.5, w: 0, h: 0 }, 'y', { value: 1.5, writable: false });
    expect(() => rect2SetInto(rect, 0, 1.5, 0, 0)).not.toThrow();
  });
});

describe('rect2FromCornersInto', () => {
  it('stores each corner in float, so a rect a double puts past a touching edge only touches it', () => {
    const item = rect2FromCornersInto(
      { x: 0, y: 0, w: 0, h: 0 },
      249.999995,
      -998.000005,
      518.000005,
      -857.999995
    );
    expect(item).toEqual({ x: 250, y: -998, w: 268, h: 140 });
    expect(rect2Intersects(item, { x: 0, y: -858, w: 600, h: 100 })).toBe(false);
  });

  it('gives a NaN corner a rect that meets nothing', () => {
    const rect = rect2FromCornersInto({ x: 0, y: 0, w: 0, h: 0 }, NaN, 0, 10, 10);
    expect(rect2Intersects(rect, { x: -100, y: -100, w: 200, h: 200 })).toBe(false);
  });

  it('gives an empty box an inverted rect', () => {
    const rect = rect2FromCornersInto({ x: 0, y: 0, w: 0, h: 0 }, Infinity, Infinity, -Infinity, -Infinity);
    expect(rect).toEqual({ x: Infinity, y: Infinity, w: -Infinity, h: -Infinity });
  });
});

describe('rect2ExpandTo', () => {
  const POINT = { x: 10, y: 20, w: 0, h: 0 };

  it.each([
    ['past its end', { x: 15, y: 40 }, { x: 10, y: 20, w: 5, h: 20 }],
    ['before its start', { x: -5, y: 0 }, { x: -5, y: 0, w: 15, h: 20 }],
    ['on it', { x: 10, y: 20 }, POINT],
  ])('grows from a point to one %s', (_case, point, expected) => {
    expect(rect2ExpandTo(POINT, point)).toEqual(expected);
  });

  it('keeps its size for a point inside it', () => {
    const rect = { x: 10, y: 20, w: 5, h: 20 };

    expect(rect2ExpandTo(rect, { x: 12, y: 30 })).toEqual(rect);
  });

  it('ignores a coordinate that is NaN, as the comparisons of Godot do (edge case)', () => {
    expect(rect2ExpandTo(SQUARE, { x: 12, y: NaN })).toEqual({ x: 0, y: 0, w: 12, h: 10 });
  });

  it('stores the size in float32 (edge case)', () => {
    const start = { x: Math.fround(0.1), y: 0, w: 0, h: 0 };

    expect(rect2ExpandTo(start, { x: 0.3, y: 0 }).w).toBe(Math.fround(Math.fround(0.3) - Math.fround(0.1)));
  });
});
