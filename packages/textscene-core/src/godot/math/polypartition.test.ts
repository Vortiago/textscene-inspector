import { describe, expect, it } from 'vitest';
import { path } from './clipper/path.testkit';
import { doubledArea } from './polypartition';

describe('doubledArea', () => {
  it('is positive for a counter-clockwise polygon, y up', () => {
    expect(doubledArea(path('0,0 32,0 32,32 0,32'))).toBe(2048);
  });

  it('is negative for a clockwise polygon', () => {
    expect(doubledArea(path('0,32 32,32 32,0 0,0'))).toBe(-2048);
  });

  it('is zero for a polygon with no area', () => {
    expect(doubledArea(path('3,5 35,21 19,13'))).toBe(0);
  });

  it('rounds each term to float32 and adds them up in double', () => {
    const sliver = path('328.640625,261.5546875 75.546875,419.90625 174.1171875,358.234375');
    expect(doubledArea(sliver)).toBe(-0.00390625);
  });
});
