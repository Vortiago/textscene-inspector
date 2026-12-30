import { describe, expect, it } from 'vitest';
import { bakeCurve3D } from '../../../resources/curves/curve3d/bake';
import { bankedCurve } from '../../../resources/curves/curve3d/bankedCurve.testkit';
import { heading } from '../../../parser/testing/parserKit';
import { computeFollowTransform } from '../pathfollow3d/followTransform';
import { parsePathFollow3D } from '../pathfollow3d/parser';
import { pathGizmoSegments } from './pathGizmoSegments';

const FLOATS_PER_SEGMENT = 6;

function curveOf(points: string, tilts = '0, 0', properties: Record<string, string> = {}) {
  const _data = `{"points": PackedVector3Array(${points}), "tilts": PackedFloat32Array(${tilts})}`;
  return bakeCurve3D(bankedCurve({ _data, ...properties }));
}

const TURN = '0,0,0, 0,32,0, 0,0,0, 0,32,0, 0,0,0, 12,0,0';
const TILTED = '0,0,0, 0,0,-1.5, -2,0,0, 0,0,-1.5, 0,0,1.5, 2,1,0';
const STRAIGHT = '0,0,0, 0,0,0, 0,0,0, 0,0,0, 0,0,0, 3,0,4';

/** The segments as the strip through `sampleCount` samples and the bones after it. */
function drawnParts(segments: Float32Array, sampleCount: number) {
  const segment = (index: number) => [
    ...segments.subarray(index * FLOATS_PER_SEGMENT, (index + 1) * FLOATS_PER_SEGMENT),
  ];
  const stripSegments = sampleCount - 1;
  return {
    segmentCount: segments.length / FLOATS_PER_SEGMENT,
    sample: (i: number) => (i < stripSegments ? segment(i).slice(0, 3) : segment(i - 1).slice(3)),
    bones: (i: number) => [0, 1].map((side) => segment(stripSegments + i / 2 + side)),
  };
}

const close = (expected: readonly number[]) => expected.map((value) => expect.closeTo(value, 5));

// Godot 4.6.3: Curve3D.sample_baked_with_rotation at each sample.
const GODOT = [
  {
    name: 'a tight turn',
    curve: curveOf(TURN),
    samples: 518,
    bonePairs: 130,
    positions: [
      [1, [0.000047, 0.089128, 0]],
      [253, [5.459602, 23.913265, 0]],
      [517, [12, 0, 0]],
    ],
    bones: [
      [4, [0.000628, 0.39976, 0], [-0.017561, 0.339817, -0.06], [-0.017561, 0.339817, 0.06]],
      [516, [11.999952, 0.089128, 0], [12.017905, 0.149142, -0.06], [12.017905, 0.149142, 0.06]],
    ],
  },
  {
    name: 'a tilted curve',
    curve: curveOf(TILTED, '0, 1.5'),
    samples: 53,
    bonePairs: 14,
    positions: [[26, [0, 0.5, -1.125]]],
    bones: [
      [
        4,
        [-1.902638, 0.02434, -0.379585],
        [-1.880742, -0.010582, -0.303264],
        [-1.985435, 0.009639, -0.358312],
      ],
      [52, [2, 1, 0], [2.040861, 0.95252, -0.06], [1.992022, 1.062132, -0.06]],
    ],
  },
  {
    name: 'a tilted curve with no up vector',
    curve: curveOf(TILTED, '0, 1.5', { up_vector_enabled: 'false' }),
    samples: 53,
    bonePairs: 14,
    positions: [[26, [0, 0.5, -1.125]]],
    bones: [[52, [2, 1, 0], [2.013711, 0.938877, -0.06], [2.022199, 1.058576, -0.06]]],
  },
  {
    name: 'a straight span',
    curve: curveOf(STRAIGHT),
    samples: 52,
    bonePairs: 13,
    positions: [
      [1, [0.055124, 0, 0.073499]],
      [51, [3, 0, 4]],
    ],
    bones: [[4, [0.233852, 0, 0.311802], [0.149852, -0.018, 0.299802], [0.245852, -0.018, 0.227802]]],
  },
] as const;

describe('pathGizmoSegments', () => {
  it.each(GODOT)('samples $name as often as Godot', ({ curve, samples, bonePairs }) => {
    expect(drawnParts(pathGizmoSegments(curve), samples).segmentCount).toBe(samples - 1 + bonePairs * 2);
  });

  it.each(GODOT)('runs the line of $name through the samples of Godot', ({ curve, samples, positions }) => {
    const { sample } = drawnParts(pathGizmoSegments(curve), samples);
    for (const [index, position] of positions) expect(sample(index)).toEqual(close(position));
  });

  it.each(GODOT)('ends the fish bones of $name where Godot does', ({ curve, samples, bones }) => {
    const parts = drawnParts(pathGizmoSegments(curve), samples);
    for (const [index, from, left, right] of bones) {
      expect(parts.bones(index)).toEqual([close([...from, ...left]), close([...from, ...right])]);
    }
  });

  it('runs through a follower at the distance of a sample', () => {
    const curve = curveOf(TURN);
    const follower = computeFollowTransform(
      curve,
      parsePathFollow3D(heading('PathFollow3D'), { rotation_mode: '0', progress: '25.282074' })
    )!;
    expect(drawnParts(pathGizmoSegments(curve), 518).sample(253)).toEqual(close(follower.position));
  });

  it.each([
    ['one point', '0,0,0, 0,0,0, 1,2,3'],
    ['two points at one place', '0,0,0, 0,0,0, 1,2,3, 0,0,0, 0,0,0, 1,2,3'],
    ['a point at infinity', '0,0,0, 0,0,0, 0,0,0, 0,0,0, 0,0,0, inf,0,0'],
  ])('draws no segment for %s', (_label, points) => {
    expect(pathGizmoSegments(curveOf(points))).toHaveLength(0);
  });
});
