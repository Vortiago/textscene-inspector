import { describe, it, expect } from 'vitest';
import {
  convexBoundsTest,
  convexMeets,
  edgeCastsShadow,
  lightRectTest,
  type LightRect,
  type Quad2,
} from './shadowCasterEdges';
import { axisAlignedBounds } from './testing/worldEdges';
import { OccluderPolygon2DCullMode } from '../../godot/scene/lightOccluder2d';

describe('edgeCastsShadow', () => {
  it('takes every non-degenerate edge when culling is disabled', () => {
    expect(edgeCastsShadow(100, -50, 100, 50, OccluderPolygon2DCullMode.DISABLED)).toBe(true);
    expect(edgeCastsShadow(100, 50, 100, -50, OccluderPolygon2DCullMode.DISABLED)).toBe(true);
  });

  it('splits the two winding modes across the same edge', () => {
    const cw = edgeCastsShadow(100, -50, 100, 50, OccluderPolygon2DCullMode.CLOCKWISE);
    const ccw = edgeCastsShadow(100, -50, 100, 50, OccluderPolygon2DCullMode.COUNTER_CLOCKWISE);
    expect(cw).not.toBe(ccw);
  });

  it('flips which mode takes an edge when the edge is reversed', () => {
    const forward = edgeCastsShadow(100, -50, 100, 50, OccluderPolygon2DCullMode.CLOCKWISE);
    const reversed = edgeCastsShadow(100, 50, 100, -50, OccluderPolygon2DCullMode.CLOCKWISE);
    expect(forward).not.toBe(reversed);
  });

  it('rejects an edge collinear with the light, in front of it or straddling it', () => {
    for (const mode of [
      OccluderPolygon2DCullMode.DISABLED,
      OccluderPolygon2DCullMode.CLOCKWISE,
      OccluderPolygon2DCullMode.COUNTER_CLOCKWISE,
    ] as const) {
      // Pointing away from the light along +X.
      expect(edgeCastsShadow(100, 0, 200, 0, mode)).toBe(false);
      // Straddling the light.
      expect(edgeCastsShadow(-100, 0, 100, 0, mode)).toBe(false);
    }
  });

  it('rejects a zero-length edge', () => {
    expect(edgeCastsShadow(100, 50, 100, 50, OccluderPolygon2DCullMode.DISABLED)).toBe(false);
  });

  it('rejects an edge carrying a non-finite coordinate rather than emitting NaN downstream', () => {
    expect(edgeCastsShadow(NaN, 50, 100, -50, OccluderPolygon2DCullMode.DISABLED)).toBe(false);
    expect(edgeCastsShadow(100, 50, Infinity, -50, OccluderPolygon2DCullMode.DISABLED)).toBe(false);
  });
});

describe('lightRectTest', () => {
  const rect: LightRect = { minX: -10, minY: -10, maxX: 10, maxY: 10 };
  const inRect = lightRectTest(rect);

  /** The local bounds (0, 0)-(size, size) turned 45° about `origin`. */
  function turnedSquare(origin: { x: number; y: number }, size: number): Quad2 {
    const step = size / Math.SQRT2;
    return [
      origin,
      { x: origin.x + step, y: origin.y + step },
      { x: origin.x, y: origin.y + 2 * step },
      { x: origin.x - step, y: origin.y + step },
    ];
  }

  it('keeps an occluder whose bounds overlap the rect', () => {
    expect(inRect(axisAlignedBounds([5, 5, 40, 40]))).toBe(true);
  });

  it('keeps an occluder whose bounds merely touch the rect edge', () => {
    expect(inRect(axisAlignedBounds([10, 0, 40, 0]))).toBe(true);
  });

  it('drops an occluder whose bounds lie outside the rect', () => {
    expect(inRect(axisAlignedBounds([20, 20, 40, 40]))).toBe(false);
  });

  it("tests the turned bounds, as Godot's `intersects_transformed` does, not their world box", () => {
    // `renderer_canvas_render_rd.cpp:1056`: this diamond's world box overlaps the rect's corner
    // (10, 10), but the diamond itself stays clear of it.
    expect(inRect(turnedSquare({ x: 18, y: 2.5 }, 12))).toBe(false);
  });

  it('keeps an occluder whose turned bounds overlap the rect', () => {
    expect(inRect(turnedSquare({ x: 12, y: 0 }, 12))).toBe(true);
  });

  it('drops an occluder with no points, whose bounds are not finite', () => {
    expect(inRect(axisAlignedBounds([]))).toBe(false);
  });
});

describe('convexMeets', () => {
  // A unit diamond: the square (0,0)-(2,2) turned 45 degrees about (1,1).
  const diamond = [1, -0.5, 2.5, 1, 1, 2.5, -0.5, 1];
  const axes = [
    { x: 1, y: 1 },
    { x: -1, y: 1 },
  ];
  const quad = (minX: number, minY: number, maxX: number, maxY: number): Quad2 => [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];

  it('meets bounds inside the polygon, as convexBoundsTest does', () => {
    const bounds = quad(0.8, 0.8, 1.2, 1.2);
    expect(convexMeets(diamond, axes, bounds)).toBe(true);
    expect(convexBoundsTest(diamond, axes)(bounds)).toBe(true);
  });

  it('misses bounds in the corner a bounding box would wrongly take', () => {
    const bounds = quad(-0.4, -0.4, 0, 0);
    expect(convexMeets(diamond, axes, bounds)).toBe(false);
    expect(convexBoundsTest(diamond, axes)(bounds)).toBe(false);
  });

  it('agrees with the shadow map across an oblique sweep and moving skewed casters', () => {
    const sweep = new Float64Array([0, 0, -3, 4, 4, 0, 1, 4, 4, 2, 1, 6, 0, 2, -3, 6]);
    const normals = [
      { x: 1, y: 0 },
      { x: 0, y: 1 },
      { x: 4, y: 3 },
    ];
    const inSweep = convexBoundsTest(sweep, normals);
    for (let i = 0; i < 96; i++) {
      const x = (i % 12) - 5;
      const y = Math.floor(i / 12) - 1;
      const dx = Math.sin(i);
      const dy = Math.cos(i);
      const bounds: Quad2 = [
        { x, y },
        { x: x + dx, y: y + dy },
        { x: x + dx - 1, y: y + dy + 2 },
        { x: x - 1, y: y + 2 },
      ];
      expect(convexMeets(sweep, normals, bounds)).toBe(inSweep(bounds));
    }
  });

  it('meets nothing with bounds that are not finite (edge case)', () => {
    expect(convexMeets(diamond, axes, quad(0.8, 0.8, Infinity, 1.2))).toBe(false);
  });
});
