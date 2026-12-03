import { describe, expect, it } from 'vitest';
import { basisColumn } from '../../../godot/math/basis';
import { bakeCurve3D } from './bake';
import { bankedCurve } from './bankedCurve.testkit';
describe('Godot 4.6.3 baked Curve3D', () => {
  it('matches native samples including frame and linear and cubic origins', () => {
    const curve = bakeCurve3D(bankedCurve());
    expect(curve.pointCount).toBe(37);
    expect(curve.length).toBeCloseTo(5.724498, 4);
    expect(Object.values(curve.sample(1.7, true, true).position)).toEqual(
      [-1.015767, 0.459746, -0.521088].map((x) => expect.closeTo(x, 4))
    );
    expect(Object.values(curve.sample(1.7, false, true).position)).toEqual(
      [-1.015283, 0.459537, -0.520538].map((x) => expect.closeTo(x, 4))
    );
    expect(basisColumn(curve.sample(1.7, true, true).basis, 1)).toEqual(
      [0.065462, 0.979579, 0.190106].map((x) => expect.closeTo(x, 4))
    );
  });
  it('bounds depth and respects the stored interval', () => {
    for (const bake_interval of ['20', 'nan', 'inf'])
      expect(bakeCurve3D(bankedCurve({ bake_interval })).pointCount).toBe(3);
    expect(bakeCurve3D(bankedCurve({ bake_interval: '0' })).pointCount).toBe(2049);
  });
  it('clamps the distance at the two ends', () => {
    const curve = bakeCurve3D(bankedCurve());
    expect(curve.sample(-3, false, true)).toEqual(curve.sample(0, false, true));
    expect(curve.sample(100, false, true)).toEqual(curve.sample(curve.length, false, true));
  });
  it('starts with X-up on vertical paths and distributes a loop twist', () => {
    const v = (x: number, y: number, z: number) => ({ x, y, z }),
      zero = v(0, 0, 0);
    const start = { in: zero, out: v(0, 1, 0), position: zero };
    const vertical = bakeCurve3D({
      ...bankedCurve(),
      tilts: [],
      points: [start, { in: zero, out: zero, position: v(0, 2, 0) }],
    });
    expect(basisColumn(vertical.sample(0, true, true).basis, 1)).toEqual(
      [1, 0, 0].map((x) => expect.closeTo(x, 4))
    );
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
    expect(basisColumn(loop.sample(2.3, true, true).basis, 1)).toEqual(
      [0.557043, -0.667557, -0.494036].map((x) => expect.closeTo(x, 4))
    );
  });
  it('keeps the first point on an empty or single-point bake', () => {
    const curve = bankedCurve();
    for (const points of [[], curve.points.slice(0, 1)]) {
      const b = bakeCurve3D({ ...curve, points });
      expect(b.length).toBe(0);
      expect(b.sample(3, true, true).position).toEqual(points[0]?.position ?? { x: 0, y: 0, z: 0 });
    }
  });
});
