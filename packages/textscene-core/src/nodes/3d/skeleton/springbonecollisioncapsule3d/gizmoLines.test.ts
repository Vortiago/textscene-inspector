import { describe, expect, it } from 'vitest';
import { segmentsOf } from '../springbonecollision3d/gizmoLines.testkit';
import { capsuleGizmoLines } from './gizmoLines';

describe('capsuleGizmoLines', () => {
  // The cap centres stand at y = ±(4 / 2 - 1) = ±1.
  const segments = segmentsOf(capsuleGizmoLines(1, 4));

  it('draws two outlines, two rings and four sides', () => {
    expect(segments).toHaveLength(4 * 16 + 4);
  });

  it.each([
    ['the YZ outline over the top cap', 0, [0, 1, -1, 0, 1.3827, -0.9239]],
    ['the YZ outline under the bottom cap', 8, [0, -1, 1, 0, -1.3827, 0.9239]],
    // spring_bone_3d_gizmo_plugin.cpp:367-372
    ['the XY outline below the top centre', 16, [1, 1, 0, 0.9239, 0.6173, 0]],
    ['the XY outline above the bottom centre', 24, [-1, -1, 0, -0.9239, -0.6173, 0]],
    ['the top ring', 32, [0, 1, -1, -0.3827, 1, -0.9239]],
    ['the bottom ring', 48, [0, -1, -1, -0.3827, -1, -0.9239]],
    ['the right side', 64, [1, 1, 0, 1, -1, 0]],
    ['the left side', 65, [-1, 1, 0, -1, -1, 0]],
    ['the forward side', 66, [0, 1, -1, 0, -1, -1]],
    ['the back side', 67, [0, 1, 1, 0, -1, 1]],
  ])('starts %s', (_label, index, expected) => {
    expect(segments[index]).toEqual(expected);
  });

  it('puts both cap centres on the origin where the height is two radii', () => {
    expect(segmentsOf(capsuleGizmoLines(0.5, 1))[64]).toEqual([0.5, 0, 0, 0.5, 0, 0]);
  });
});
