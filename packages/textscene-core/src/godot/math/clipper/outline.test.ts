import { describe, expect, it } from 'vitest';
import { Outline, OutlinePoint } from './outline';

function ring(outline: Outline, ...xs: number[]): OutlinePoint {
  const [first, ...others] = xs;
  const start = new OutlinePoint({ x: first!, y: 0 }, outline);
  others.reduce((last, x) => last.insertAfter({ x, y: 0 }), start);
  outline.start = start;
  return start;
}

function xsOf(start: OutlinePoint): number[] {
  const xs = [start.point.x];
  for (let at = start.next; at !== start; at = at.next) xs.push(at.point.x);
  return xs;
}

describe('OutlinePoint', () => {
  it('is a ring of its own', () => {
    expect(xsOf(ring(new Outline(0, null, null), 1))).toEqual([1]);
  });

  it('inserts a point on either side of it', () => {
    const start = ring(new Outline(0, null, null), 1, 3);
    start.insertAfter({ x: 2, y: 0 });
    start.insertBefore({ x: 4, y: 0 });
    expect(xsOf(start)).toEqual([1, 2, 3, 4]);
  });

  it('cuts a ring in two where two pairs link across it', () => {
    const start = ring(new Outline(0, null, null), 1, 2, 3, 4);
    const third = start.next.next;
    const fourth = third.next;
    start.next.linkTo(start);
    fourth.linkTo(third);
    expect(xsOf(start)).toEqual([1, 2]);
    expect(xsOf(third)).toEqual([3, 4]);
  });
});

describe('Outline', () => {
  it('follows the owners to the outline that has the points', () => {
    const holder = new Outline(0, null, null);
    ring(holder, 1);
    const middle = new Outline(1, null, holder);
    expect(new Outline(2, null, middle).holder()).toBe(holder);
    expect(holder.holder()).toBe(holder);
  });

  it('has no holder where no owner has points (edge case)', () => {
    expect(new Outline(1, null, new Outline(0, null, null)).holder()).toBeNull();
  });

  it('breaks the circle when it joins an outline that it owns', () => {
    const outline = new Outline(0, null, null);
    const owned = new Outline(1, null, outline);
    ring(outline, 1);
    outline.joinTo(owned);
    expect(outline.owner).toBe(owned);
    expect(owned.owner).toBeNull();
  });

  it('claims every point of its ring', () => {
    const start = ring(new Outline(0, null, null), 1, 2, 3);
    const outline = new Outline(1, start, null);
    outline.claimPoints();
    expect([start, start.next, start.next.next].map((point) => point.outline)).toEqual([
      outline,
      outline,
      outline,
    ]);
  });
});
