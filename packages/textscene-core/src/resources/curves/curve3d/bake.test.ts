import { describe, expect, it } from 'vitest';
import { basisColumn } from '../../../godot/math/basis';
import { bakeCurve3D } from './bake';
import { bankedCurve } from './bankedCurve.testkit';
describe('Godot 4.6.3 baked Curve3D', () => {
  it('matches the native distance and number of baked points', () => {
    const curve = bakeCurve3D(bankedCurve());
    expect(curve.pointCount).toBe(37);
    expect(curve.length).toBeCloseTo(5.724498, 4);
  });

  it.each([
    [true, [-1.015767, 0.459746, -0.521088]],
    [false, [-1.015283, 0.459537, -0.520538]],
  ] as const)('samples the native origin with cubic interpolation %s', (cubic, expected) => {
    const curve = bakeCurve3D(bankedCurve());
    expect(Object.values(curve.samplePosition(1.7, cubic))).toEqual(
      expected.map((x) => expect.closeTo(x, 4))
    );
  });

  it('samples the transported up vector', () => {
    const curve = bakeCurve3D(bankedCurve());
    expect(basisColumn(curve.sampleWithRotation(1.7, true).basis, 1)).toEqual(
      [0.065462, 0.979579, 0.190106].map((x) => expect.closeTo(x, 4))
    );
  });

  it.each(['20', 'nan', 'inf'])('does not subdivide at the stored interval %s', (bake_interval) => {
    expect(bakeCurve3D(bankedCurve({ bake_interval })).pointCount).toBe(3);
  });

  it('stops subdivision at the native depth bound for a zero interval', () => {
    expect(bakeCurve3D(bankedCurve({ bake_interval: '0' })).pointCount).toBe(2049);
  });
  it('clamps the distance at the two ends', () => {
    const curve = bakeCurve3D(bankedCurve());
    expect(curve.sampleWithRotation(-3, false)).toEqual(curve.sampleWithRotation(0, false));
    expect(curve.sampleWithRotation(100, false)).toEqual(curve.sampleWithRotation(curve.length, false));
  });
  const v = (x: number, y: number, z: number) => ({ x, y, z });
  const zero = v(0, 0, 0);
  const start = { in: zero, out: v(0, 1, 0), position: zero };

  it('starts with X-up on a vertical path', () => {
    const vertical = bakeCurve3D({
      ...bankedCurve(),
      tilts: [],
      points: [start, { in: zero, out: zero, position: v(0, 2, 0) }],
    });
    expect(basisColumn(vertical.sampleWithRotation(0, true).basis, 1)).toEqual(
      [1, 0, 0].map((x) => expect.closeTo(x, 4))
    );
  });

  it('distributes the twist when the two ends coincide', () => {
    const loop = bakeCurve3D({
      ...bankedCurve(),
      tilts: [],
      points: [
        start,
        { position: v(1, 2, 1), in: v(-1, 0, 0), out: v(1, 0, 0) },
        { position: v(2, 0, -1), in: v(1, 1, 0), out: v(-1, -1, 1) },
        { position: zero, in: v(0, -1, 0), out: zero },
      ],
    });
    expect(loop.pointCount).toBe(68);
    expect(basisColumn(loop.sampleWithRotation(2.3, true).basis, 1)).toEqual(
      [0.557043, -0.667557, -0.494036].map((x) => expect.closeTo(x, 4))
    );
  });
  it('keeps the first point on an empty or single-point bake', () => {
    const curve = bankedCurve();
    for (const points of [[], curve.points.slice(0, 1)]) {
      const b = bakeCurve3D({ ...curve, points });
      expect(b.length).toBe(0);
      expect(b.samplePosition(3, true)).toEqual(points[0]?.position ?? { x: 0, y: 0, z: 0 });
    }
  });
});
