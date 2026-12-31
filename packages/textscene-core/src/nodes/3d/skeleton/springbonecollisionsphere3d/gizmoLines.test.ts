import { describe, expect, it } from 'vitest';
import { segmentsOf } from '../springbonecollision3d/gizmoLines.testkit';
import { sphereGizmoLines } from './gizmoLines';

// cos and sin of 22.5 degrees: 0.9239 and 0.3827.
describe('sphereGizmoLines', () => {
  const segments = segmentsOf(sphereGizmoLines(2));

  it('draws three circles of 16 segments', () => {
    expect(segments).toHaveLength(48);
  });

  it.each([
    ['from up toward +z', 0, [0, 2, 0, 0, 1.8478, 0.7654]],
    ['from right toward down', 16, [2, 0, 0, 1.8478, -0.7654, 0]],
    ['from forward toward left', 32, [0, 0, -2, -0.7654, 0, -1.8478]],
  ])('turns a circle %s', (_label, index, expected) => {
    expect(segments[index]).toEqual(expected);
  });

  it('closes each circle on its first point', () => {
    for (const first of [0, 16, 32])
      expect(segments[first + 15]!.slice(3)).toEqual(segments[first]!.slice(0, 3));
  });

  it('collapses to the origin at radius 0', () => {
    expect(
      segmentsOf(sphereGizmoLines(0))
        .flat()
        .every((value) => value === 0)
    ).toBe(true);
  });

  it('turns through the origin at a negative radius', () => {
    expect(segmentsOf(sphereGizmoLines(-1))[0]!.slice(0, 3)).toEqual([0, -1, 0]);
  });
});
