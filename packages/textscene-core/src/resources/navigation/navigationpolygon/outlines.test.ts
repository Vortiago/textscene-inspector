import { describe, expect, it } from 'vitest';
import { decodedResource } from '../../reading/decodedResource.testkit';
import { NAVIGATION_POLYGON_OUTLINES } from './outlines';

describe('NAVIGATION_POLYGON_OUTLINES', () => {
  it('reads each outline as points', () => {
    const outlines = 'Array[PackedVector2Array]([PackedVector2Array(0, 0, 10, 0, 0, 10)])';
    expect(decodedResource(NAVIGATION_POLYGON_OUTLINES, { outlines })).toEqual([
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ],
    ]);
  });

  it('reads a polygon with no outlines as none', () => {
    expect(decodedResource(NAVIGATION_POLYGON_OUTLINES, {})).toEqual([]);
  });

  it('declines an unreadable outline', () => {
    expect(
      decodedResource(NAVIGATION_POLYGON_OUTLINES, { outlines: '[PackedVector2Array(0, x)]' })
    ).toBeNull();
  });
});
