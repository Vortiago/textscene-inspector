import { describe, expect, it } from 'vitest';
import { Outline, OutlinePoint } from './outline';
import type { SweepEdge } from './sweepEdge';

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
    expect(xsOf(ring(new Outline(0, null), 1))).toEqual([1]);
  });

  it('inserts a point on either side of it', () => {
    const start = ring(new Outline(0, null), 1, 3);
    start.insertAfter({ x: 2, y: 0 });
    start.insertBefore({ x: 4, y: 0 });
    expect(xsOf(start)).toEqual([1, 2, 3, 4]);
  });

  it('cuts a ring in two where two pairs link across it', () => {
    const start = ring(new Outline(0, null), 1, 2, 3, 4);
    const third = start.next.next;
    const fourth = third.next;
    start.next.linkTo(start);
    fourth.linkTo(third);
    expect(xsOf(start)).toEqual([1, 2]);
    expect(xsOf(third)).toEqual([3, 4]);
  });
});

describe('Outline', () => {
  it('is the holder of its points', () => {
    const outline = new Outline(0, null);
    expect(outline.holder()).toBe(outline);
  });

  it('follows each outline that took the points to the one that has them now', () => {
    const [first, second, third] = [new Outline(0, null), new Outline(1, null), new Outline(2, null)];
    ring(third!, 1);
    third!.yieldTo(second!);
    second!.yieldTo(first!);
    expect(third!.holder()).toBe(first);
    expect(third!.start).toBeNull();
  });

  it('replaces the edge at either end', () => {
    const [front, back, other] = ['front', 'back', 'other'].map((name) => ({ name }) as unknown as SweepEdge);
    const outline = new Outline(0, null);
    outline.frontEdge = front!;
    outline.backEdge = back!;
    outline.replaceEdge(front!, other!);
    expect([outline.frontEdge, outline.backEdge]).toEqual([other, back]);
    outline.replaceEdge(back!, front!);
    expect([outline.frontEdge, outline.backEdge]).toEqual([other, front]);
    outline.swapEnds();
    expect([outline.frontEdge, outline.backEdge]).toEqual([front, other]);
  });

  it('finds the holder of a chain longer than the call stack', () => {
    const outlines = Array.from({ length: 50_000 }, (_, index) => new Outline(index, null));
    outlines.forEach((outline, index) => index > 0 && outline.yieldTo(outlines[index - 1]!));
    expect(outlines.at(-1)!.holder()).toBe(outlines[0]);
  });

  it('claims every point of its ring', () => {
    const start = ring(new Outline(0, null), 1, 2, 3);
    const outline = new Outline(1, start);
    outline.claimPoints();
    expect([start, start.next, start.next.next].map((point) => point.outline)).toEqual([
      outline,
      outline,
      outline,
    ]);
  });
});
