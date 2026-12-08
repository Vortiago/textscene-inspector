import { describe, expect, it } from 'vitest';
import { basisColumn, basisFromQuaternion } from '../../../godot/math/basis.js';
import { bakeCurve3D } from '../../../resources/curves/curve3d/bake';
import { bankedCurve } from '../../../resources/curves/curve3d/bankedCurve.testkit';
import { computeFollowTransform } from './followTransform';
import { parsePathFollow3D } from './parser';

const heading = { type: 'node', attributes: { type: 'PathFollow3D', name: 'Follow' } };
const curves = {
  transported: bakeCurve3D(bankedCurve()),
  world: bakeCurve3D(bankedCurve({ up_vector_enabled: 'false' })),
};
function follow(properties: Record<string, string>, up = true) {
  const props = parsePathFollow3D(heading, { progress: '1.7', ...properties });
  return computeFollowTransform(up ? curves.transported : curves.world, props)!;
}

function columns(transform: ReturnType<typeof follow>) {
  const [x, y, z, w] = transform.quaternion;
  const basis = basisFromQuaternion({ x, y, z, w });
  return [0, 1, 2].flatMap((i) => basisColumn(basis, i).map((v) => v * transform.scale[i]!));
}

// Godot 4.6.3, after the PathFollow3D enters the tree (path_3d.cpp:316-325).
const frames: [number, boolean, boolean, number[]][] = [
  [0, false, true, [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]],
  [1, false, true, [0.765812, 0.0, 0.643064, 0.0, 1.0, 0.0, -0.643064, 0.0, 0.765812]],
  [2, false, true, [0.765812, 0.0, 0.643064, -0.067562, 0.994466, 0.080458, -0.639505, -0.105062, 0.761574]],
  [
    3,
    false,
    true,
    [0.765995, -0.171428, 0.619568, 0.065462, 0.979579, 0.190106, -0.639505, -0.105062, 0.761574],
  ],
  [4, false, true, [0.765812, 0.0, 0.643064, -0.067562, 0.994466, 0.080458, -0.639505, -0.105062, 0.761574]],
  [0, true, true, [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0]],
  [
    1,
    true,
    true,
    [0.732205, -0.385176, 0.561707, 0.300217, 0.922807, 0.241447, -0.611347, -0.008155, 0.791321],
  ],
  [
    2,
    true,
    true,
    [0.732205, -0.385176, 0.561707, 0.234326, 0.916843, 0.323249, -0.639505, -0.105062, 0.761574],
  ],
  [
    3,
    true,
    true,
    [0.680851, -0.537457, 0.497576, 0.357037, 0.836721, 0.415238, -0.639505, -0.105062, 0.761574],
  ],
  [
    4,
    true,
    true,
    [0.732205, -0.385176, 0.561707, 0.234326, 0.916843, 0.323249, -0.639505, -0.105062, 0.761574],
  ],
  [
    3,
    true,
    false,
    [0.732171, -0.385292, 0.561672, 0.234448, 0.9168, 0.323283, -0.639499, -0.105016, 0.761585],
  ],
  [
    4,
    true,
    false,
    [0.7322, -0.385178, 0.561712, 0.234357, 0.916848, 0.323214, -0.639499, -0.105016, 0.761585],
  ],
];

describe('the mounted PathFollow3D transform', () => {
  it('takes the first handle as its tangent at the exact float tolerance', () => {
    const zero = { x: 0, y: 0, z: 0 };
    const curve = bakeCurve3D({
      points: [
        { in: zero, out: { x: Math.fround(0.00001), y: 0, z: 0 }, position: zero },
        { in: zero, out: zero, position: { x: 0, y: 1, z: 0 } },
      ],
      tilts: [],
      bakeInterval: 0.2,
      upVectorEnabled: true,
    });
    const props = parsePathFollow3D(heading, { rotation_mode: '3', progress: '0' });
    expect(columns(computeFollowTransform(curve, props)!)).toEqual(
      [0, 0, 1, 0, 1, 0, -1, 0, 0].map((v) => expect.closeTo(v, 5))
    );
  });

  it('takes the native arc halfway between frames 180 degrees apart', () => {
    const zero = { x: 0, y: 0, z: 0 };
    const diagonal = { x: 0, y: 1, z: 1 };
    const curve = bakeCurve3D({
      points: [
        { in: zero, out: zero, position: zero },
        { in: zero, out: diagonal, position: { x: 1, y: 1, z: 0 } },
        { in: zero, out: zero, position: diagonal },
      ],
      tilts: [],
      bakeInterval: 20,
      upVectorEnabled: true,
    });
    const props = parsePathFollow3D(heading, { rotation_mode: '3', progress: '2.1213203' });
    expect(columns(computeFollowTransform(curve, props)!)).toEqual(
      [-0.707107, -0.707107, 0, -0.707107, 0.707107, 0, 0, 0, -1].map((v) => expect.closeTo(v, 5))
    );
  });

  it('keeps the native transported frame when a path doubles back on a sloped segment', () => {
    const zero = { x: 0, y: 0, z: 0 };
    const curve = bakeCurve3D({
      points: [{ x: 0, y: 0, z: 1 }, zero, { x: 1, y: 4, z: -1 }, zero].map((position) => ({
        in: zero,
        out: zero,
        position,
      })),
      tilts: [],
      bakeInterval: 20,
      upVectorEnabled: true,
    });
    const props = parsePathFollow3D(heading, { rotation_mode: '3', progress: '7.1139607429504395' });
    expect(columns(computeFollowTransform(curve, props)!)).toEqual(
      [0.407464, 0.893599, -0.188291, -0.179835, 0.280661, 0.942809, 0.895339, -0.3503, 0.27506].map((v) =>
        expect.closeTo(v, 5)
      )
    );
  });

  it.each(frames)('mode %i, tilt %s and transport %s', (mode, tilt, up, expected) => {
    const result = follow({ rotation_mode: String(mode), tilt_enabled: String(tilt) }, up);
    expect(columns(result)).toEqual(expected.map((v) => expect.closeTo(v, 4)));
  });

  it.each([
    [0, [-0.715766, 0.659746, -0.521088]],
    [3, [-0.740104, 0.465853, -0.288767]],
  ] as const)('applies local offsets before authored scale in mode %i', (mode, expected) => {
    const transform = follow({
      rotation_mode: String(mode),
      h_offset: '0.3',
      v_offset: '0.2',
      transform: 'Transform3D(2,0,0,0,3,0,0,0,4,4,5,6)',
    });
    expect(transform.position).toEqual(expected.map((v) => expect.closeTo(v, 4)));
    expect(transform.scale).toEqual([2, 3, 4]);
  });

  it('reverses local X and Z for model front before rolling around the sampled tangent', () => {
    const model = follow({ use_model_front: 'true' });
    expect(columns(model)).toEqual(
      [-0.680851, 0.537457, -0.497576, 0.357037, 0.836721, 0.415238, 0.639505, 0.105062, -0.761574].map((v) =>
        expect.closeTo(v, 4)
      )
    );
  });

  it('keeps progress at zero when its single-precision store overflows', () => {
    expect(follow({ progress: '1e39' })).toEqual(follow({ progress: '0' }));
  });

  it('keeps the signs of a mirrored authored scale', () => {
    expect(follow({ transform: 'Transform3D(-2,0,0,0,3,0,0,0,4,0,0,0)' }).scale).toEqual([-2, -3, -4]);
  });

  it('keeps a singular authored scale', () => {
    expect(follow({ transform: 'Transform3D(0,0,0,0,1,0,0,0,2,0,0,0)' }).scale).toEqual([0, 0, 0]);
  });

  it('leaves the authored transform in place for a missing curve or zero length', () => {
    const props = parsePathFollow3D(heading, { progress: '1.7' });
    for (const curve of [null, bakeCurve3D({ ...bankedCurve(), points: [] })])
      expect(computeFollowTransform(curve, props)).toBeNull();
  });
});
