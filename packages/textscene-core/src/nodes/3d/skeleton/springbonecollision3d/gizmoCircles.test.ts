import { describe, expect, it } from 'vitest';
import { vector3sFlat } from '../../../../resources/shapes/packedElements';
import { circleSegments, XZ_CIRCLE_FROM_FORWARD } from './gizmoCircles';
import { segmentsOf } from './gizmoLines.testkit';

const segmentsAt = (...circle: Parameters<typeof circleSegments>) =>
  segmentsOf(vector3sFlat(circleSegments(...circle)));

describe('circleSegments', () => {
  it('joins each point to the next, and the last to the first', () => {
    const segments = segmentsAt(XZ_CIRCLE_FROM_FORWARD, 1);
    segments.forEach((segment, i) =>
      expect(segment.slice(3)).toEqual(segments[(i + 1) % segments.length]!.slice(0, 3))
    );
  });

  it('turns each half about its own centre', () => {
    const segments = segmentsAt(XZ_CIRCLE_FROM_FORWARD, 1, [
      { x: 0, y: 5, z: 0 },
      { x: 0, y: -5, z: 0 },
    ]);
    const heights = segments.map((segment) => [segment[1], segment[4]]);
    expect(heights).toEqual([...Array(8).fill([5, 5]), ...Array(8).fill([-5, -5])]);
  });

  it('collapses to its centre at radius 0 (edge case)', () => {
    expect(new Set(segmentsAt(XZ_CIRCLE_FROM_FORWARD, 0).flat())).toEqual(new Set([0]));
  });
});
