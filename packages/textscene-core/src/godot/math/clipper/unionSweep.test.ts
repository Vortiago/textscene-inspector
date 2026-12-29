import { describe, expect, it } from 'vitest';
import { path } from './path.testkit';
import { unionNonZero } from './unionSweep';

const unionOf = (...polygons: string[]) => unionNonZero(polygons.map(path));

describe('unionNonZero', () => {
  it('goes round an area where two polygons overlap once', () => {
    expect(unionOf('0,0 80,0 80,80 0,80', '40,40 120,40 120,120 40,120')).toEqual([
      path('80,40 120,40 120,120 40,120 40,80 0,80 0,0 80,0'),
    ]);
  });

  it('winds a hole against its outline', () => {
    expect(unionOf('0,0 90,0 90,90 0,90', '30,30 30,60 60,60 60,30')).toEqual([
      path('90,90 0,90 0,0 90,0'),
      path('30,60 60,60 60,30 30,30'),
    ]);
  });

  it('has no path for polygons that cancel out (edge case)', () => {
    expect(unionOf('0,0 80,0 80,80 0,80', '0,80 80,80 80,0 0,0')).toEqual([]);
  });

  it('has no path for no polygons', () => {
    expect(unionOf()).toEqual([]);
  });
});
