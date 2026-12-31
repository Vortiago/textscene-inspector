import { expect, describe, it } from 'vitest';
import { segmentsOf } from '../springbonecollision3d/gizmoLines.testkit';
import { planeGizmoLines } from './gizmoLines';

describe('planeGizmoLines', () => {
  const segments = segmentsOf(planeGizmoLines());

  it('draws two arrows of 7 segments and four sides of 5 dashes', () => {
    expect(segments).toHaveLength(2 * 7 + 4 * 5);
  });

  it('outlines an arrow along the normal', () => {
    expect(segments.slice(0, 7)).toEqual([
      [0, 0.5, 0, -0.1, 0.3, 0],
      [-0.1, 0.3, 0, -0.05, 0.3, 0],
      [-0.05, 0.3, 0, -0.05, 0, 0],
      [-0.05, 0, 0, 0.05, 0, 0],
      [0.05, 0, 0, 0.05, 0.3, 0],
      [0.05, 0.3, 0, 0.1, 0.3, 0],
      [0.1, 0.3, 0, 0, 0.5, 0],
    ]);
  });

  it('turns the second arrow a quarter about the normal', () => {
    expect(segments[7]).toEqual([0, 0.5, 0, 0, 0.3, 0.1]);
  });

  it.each([
    ['right', 14, [0.5, 0, 0.5, 0.5, 0, 0.3889], [0.5, 0, 0.2778, 0.5, 0, 0.1667]],
    ['forward', 19, [0.5, 0, -0.5, 0.3889, 0, -0.5], [0.2778, 0, -0.5, 0.1667, 0, -0.5]],
    ['left', 24, [-0.5, 0, -0.5, -0.5, 0, -0.3889], [-0.5, 0, -0.2778, -0.5, 0, -0.1667]],
    ['back', 29, [-0.5, 0, 0.5, -0.3889, 0, 0.5], [-0.2778, 0, 0.5, -0.1667, 0, 0.5]],
  ])('dashes the %s side with a gap as long as a dash', (_label, index, first, second) => {
    expect(segments.slice(index, index + 2)).toEqual([first, second]);
  });
});
