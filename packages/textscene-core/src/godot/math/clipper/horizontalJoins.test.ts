import { describe, expect, it } from 'vitest';
import { HorizontalJoins } from './horizontalJoins';
import { OutlinePoint } from './outline';
import { OutlineDrawing } from './outlineDrawing';
import { path } from './path.testkit';

function outlineOf(drawing: OutlineDrawing, text: string): OutlinePoint {
  const [first, ...others] = path(text);
  const outline = drawing.add(null);
  const start = new OutlinePoint(first!, outline);
  others.reduce((last, corner) => last.insertAfter(corner), start);
  outline.start = start;
  return start;
}

/** The corner counts of the outlines after the segments at the two starts meet. */
function cornerCountsAfterJoin(...outlines: string[]): (number | null)[] {
  const drawing = new OutlineDrawing();
  const joins = new HorizontalJoins();
  for (const text of outlines) joins.touch(outlineOf(drawing, text));
  joins.matchSegments();
  joins.apply(drawing);
  return drawing.outlines.map(({ start }) => start && ringFrom(start).length);
}

function ringFrom(start: OutlinePoint): OutlinePoint[] {
  const ring = [start];
  for (let at = start.next; at !== start; at = at.next) ring.push(at);
  return ring;
}

describe('HorizontalJoins', () => {
  it('joins two outlines whose horizontal segments go against each other', () => {
    expect(cornerCountsAfterJoin('0,8 8,8 8,0 0,0', '8,8 0,8 0,16 8,16')).toEqual([10, null]);
  });

  it('leaves two segments apart that go the same way', () => {
    expect(cornerCountsAfterJoin('0,8 8,8 8,0 0,0', '0,8 8,8 8,16 0,16')).toEqual([4, 4]);
  });

  it('leaves two segments apart that only touch (edge case)', () => {
    expect(cornerCountsAfterJoin('0,8 8,8 8,0 0,0', '16,8 8,8 8,16 16,16')).toEqual([4, 4]);
  });

  it('cuts one outline in two where its own segments go against each other', () => {
    const drawing = new OutlineDrawing();
    const joins = new HorizontalJoins();
    const start = outlineOf(drawing, '0,8 8,8 8,0 12,0 12,12 8,12 8,8 0,8 0,12 -4,12 -4,0 0,0');
    joins.touch(start);
    joins.touch(start.next.next.next.next.next.next);
    joins.matchSegments();
    joins.apply(drawing);
    expect(drawing.outlines).toHaveLength(2);
    for (const outline of drawing.outlines) {
      const ring = ringFrom(outline.start!);
      expect(ring.map((corner) => corner.outline)).toEqual(ring.map(() => outline));
    }
    expect(drawing.outlines.map(({ start: first }) => ringFrom(first!).length)).toEqual([8, 6]);
  });
});
