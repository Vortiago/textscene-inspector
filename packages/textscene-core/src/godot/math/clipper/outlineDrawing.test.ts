import { beforeEach, describe, expect, it } from 'vitest';
import { localMinima } from './localMinima';
import { OutlineDrawing } from './outlineDrawing';
import { boundsFrom, type SweepEdge } from './sweepEdge';
import { path } from './path.testkit';

const BOTTOM = { x: 4, y: 8 };
const TOP = { x: 4, y: 0 };

describe('OutlineDrawing', () => {
  let drawing: OutlineDrawing;
  let left: SweepEdge;
  let right: SweepEdge;

  beforeEach(() => {
    drawing = new OutlineDrawing();
    [left, right] = boundsFrom(localMinima([path('4,8 0,4 4,0 8,4')])[0]!);
    left.next = right;
    right.previous = left;
  });

  const cornersFromStart = () => {
    const { start } = drawing.outlines[0]!;
    const corners = [start!.point];
    for (let at = start!.next; at !== start; at = at.next) corners.push(at.point);
    return corners;
  };

  it('draws an outline from both ends, and closes it at the top', () => {
    drawing.open(left, right, BOTTOM, true);
    drawing.append(left, { x: 0, y: 4 });
    drawing.append(right, { x: 8, y: 4 });
    drawing.close(left, right, TOP);

    expect(cornersFromStart()).toEqual(path('4,0 8,4 4,8 0,4'));
    expect([left.outline, right.outline]).toEqual([null, null]);
  });

  it('adds a point once where the end is there already (edge case)', () => {
    drawing.open(left, right, BOTTOM, true);
    expect(drawing.append(left, BOTTOM)).toBe(drawing.lastOf(left));
    expect(cornersFromStart()).toEqual([BOTTOM]);
  });

  it('fails where two front ends meet (error case)', () => {
    drawing.open(left, right, BOTTOM, true);
    drawing.close(left, left, TOP);
    expect(drawing.hasFailed).toBe(true);
  });

  it('gives the points of the newer outline to the older one', () => {
    const [otherLeft, otherRight] = boundsFrom(localMinima([path('14,8 10,4 14,0 18,4')])[0]!);
    drawing.open(left, right, BOTTOM, true);
    drawing.open(otherLeft, otherRight, { x: 14, y: 8 }, true);
    drawing.join(right, otherLeft, BOTTOM);

    const [older, newer] = drawing.outlines;
    expect(newer!.start).toBeNull();
    expect(newer!.holder()).toBe(older);
    expect(otherRight.outline).toBe(older);
    expect(cornersFromStart()).toEqual(path('4,8 14,8'));
  });

  it('gives the points of the newer outline to the older one on its right', () => {
    const [otherLeft, otherRight] = boundsFrom(localMinima([path('14,8 10,4 14,0 18,4')])[0]!);
    drawing.open(otherLeft, otherRight, { x: 14, y: 8 }, true);
    drawing.open(left, right, BOTTOM, true);
    drawing.join(right, otherLeft, BOTTOM);
    expect(drawing.outlines.map((outline) => outline.holder().index)).toEqual([0, 0]);
  });

  it('draws two joined edges apart again from a point', () => {
    drawing.open(left, right, BOTTOM, true);
    drawing.join(left, right, TOP);
    expect([left.joinedTo, right.joinedTo]).toEqual(['next', 'previous']);

    drawing.unjoin(right, { x: 4, y: -4 });
    expect([left.joinedTo, right.joinedTo]).toEqual([null, null]);
    expect(left.outline).toBe(drawing.outlines[1]);
    expect(left.outline!.start!.point).toEqual({ x: 4, y: -4 });
  });

  it('swaps the ends that two edges draw', () => {
    drawing.open(left, right, BOTTOM, true);
    drawing.swap(left, right);
    expect(right.drawsFront()).toBe(true);
    expect(drawing.outlines[0]!.backEdge).toBe(left);
  });
});
