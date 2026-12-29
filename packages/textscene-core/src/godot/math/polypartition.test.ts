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
    expect(doubledArea(path('0,0 32,0 16,0'))).toBe(0);
  });

  it('rounds each term to float32, which turns the sign of a sliver', () => {
    const sliver = path('210.734375,502.265625 216.3671875,503.09375 211.375,502.359375');
    expect(doubledArea(sliver)).toBe(0.0078125);
  });
});
