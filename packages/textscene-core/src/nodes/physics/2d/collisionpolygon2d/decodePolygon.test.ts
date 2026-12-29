import { describe, expect, it } from 'vitest';
import { decodePolygon } from './decodePolygon';

describe('decodePolygon', () => {
  it.each([
    ['the points (happy path)', { polygon: 'PackedVector2Array(1, 2.5, -3, 4)' }, [1, 2.5, -3, 4]],
    ['none for no polygon (edge case)', {}, []],
    ['none for a value it cannot read (error path)', { polygon: 'Vector2(1, 2)' }, []],
  ])('reads %s', (_case, raw, expected) => {
    expect([...decodePolygon(raw)]).toEqual(expected);
  });
});
