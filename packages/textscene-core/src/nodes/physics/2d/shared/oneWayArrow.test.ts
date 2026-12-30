import { describe, expect, it } from 'vitest';
import { oneWayArrow } from './oneWayArrow';

describe('oneWayArrow', () => {
  // collision_shape_2d.cpp:118, collision_polygon_2d.cpp:155
  it.each([2, 3])('is a %d px line down to y 20, and a head of 8 px below it', (width) => {
    const [line, head] = oneWayArrow(width);

    expect(line).toMatchObject({
      kind: 'stroke',
      width,
      points: [
        { x: 0, y: 0 },
        { x: 0, y: 20 },
      ],
    });
    expect(head).toMatchObject({
      kind: 'fill',
      points: [
        { x: 0, y: 28 },
        { x: expect.closeTo(5.657, 3), y: 20 },
        { x: expect.closeTo(-5.657, 3), y: 20 },
      ],
    });
  });

  it('keeps its head for a line of no width (edge case)', () => {
    expect(oneWayArrow(0).map(({ kind }) => kind)).toEqual(['stroke', 'fill']);
  });
});
