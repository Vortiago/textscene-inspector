import { describe, expect, it } from 'vitest';
import { cleanPaths } from './cleanPaths';
import { Outline, OutlinePoint } from './outline';
import { path } from './path.testkit';

function ringOf(text: string): OutlinePoint {
  const [first, ...others] = path(text);
  const start = new OutlinePoint(first!, new Outline(0, null, null));
  others.reduce((last, corner) => last.insertAfter(corner), start);
  return start;
}

const cleaned = (...rings: string[]) => cleanPaths(rings.map(ringOf));

describe('cleanPaths', () => {
  it('starts a path at the corner after the start of the ring', () => {
    expect(cleaned('0,0 9,0 9,9 0,9')).toEqual([path('9,0 9,9 0,9 0,0')]);
  });

  it('keeps a corner on a line, and drops a spike', () => {
    expect(cleaned('0,0 4,0 9,0 9,20 9,9 0,9')).toEqual([path('4,0 9,0 9,9 0,9 0,0')]);
  });

  it('cuts off a loop where the ring crosses itself', () => {
    expect(cleaned('0,0 40,40 40,0 0,60')).toEqual([path('24,24 0,60 0,0'), path('40,40 40,0 24,24')]);
  });

  it.each([
    ['of two corners', '0,0 9,9'],
    ['of one corner', '3,3'],
    ['of a triangle with two corners a step apart', '0,0 1,1 9,0'],
  ])('drops a ring %s', (_name, ring) => {
    expect(cleaned(ring)).toEqual([]);
  });
});
