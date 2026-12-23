import { describe, expect, it } from 'vitest';
import { inkFailures } from './inkFailures.mjs';

describe('inkFailures', () => {
  it('passes a view that drew as many pixels as the floor', () => {
    expect(inkFailures('3D', 2000, 2000)).toEqual([]);
  });

  it('names the view, the floor and the pixels of a view that drew fewer', () => {
    expect(inkFailures('3D', 1999, 2000)).toEqual(['3D: expected at least 2000 drawn pixels, got 1999']);
  });

  it('fails a view with no ink reading', () => {
    expect(inkFailures('2D', undefined, 5000)).toEqual([
      '2D: expected at least 5000 drawn pixels, got undefined',
    ]);
  });
});
