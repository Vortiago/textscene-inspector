/**
 * Pins the clip geometry: the world rect, Godot's scissor rounding, and the rect-to-planes
 * conversion, each on plain values with no renderer.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  canvasClipRectInto,
  localRectClipPlanes,
  localRectClipPlanesInto,
  quantizeClipRectInto,
  targetClipRectInto,
  withAdditionalClipPlanes,
  worldClipRectInto,
} from './controlClipGeometry';
import type { Rect2 } from '../../../godot/math/rect2';

const blankRect = (): Rect2 => ({ x: 0, y: 0, w: 0, h: 0 });

describe('withAdditionalClipPlanes', () => {
  it('returns the SAME inherited array when nothing new is added (edge: no re-render churn)', () => {
    const inherited: readonly THREE.Plane[] = [new THREE.Plane()];
    expect(withAdditionalClipPlanes(inherited, [])).toBe(inherited);
  });

  it('concatenates inherited + own planes, inherited first', () => {
    const parentPlane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
    const ownPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    expect(withAdditionalClipPlanes([parentPlane], [ownPlane])).toEqual([parentPlane, ownPlane]);
  });
});

describe('localRectClipPlanes', () => {
  // A Rect2 is +Y down and the planes negate Y, so a kept point falls inside the rect once Y is negated.
  const rect: Rect2 = { x: 100, y: 50, w: 200, h: 80 }; // local x in [100,300], y in [50,130]

  function distances(planes: readonly THREE.Plane[], x: number, y: number): number[] {
    const p = new THREE.Vector3(x, y, 0);
    return planes.map((plane) => plane.distanceToPoint(p));
  }

  it('produces exactly 4 planes', () => {
    expect(localRectClipPlanes(rect)).toHaveLength(4);
  });

  it('keeps a point just inside every edge (distance >= 0)', () => {
    const planes = localRectClipPlanes(rect);
    // left=100 -> x=101; right=300 -> x=299; top(local y=50) -> world y=-51;
    // bottom(local y=130) -> world y=-129.
    for (const [x, y] of [
      [101, -60],
      [299, -60],
      [200, -51],
      [200, -129],
    ]) {
      expect(distances(planes, x!, y!).every((d) => d >= 0)).toBe(true);
    }
  });

  it('rejects a point just outside each edge (that edge’s own plane goes negative)', () => {
    const [leftPlane, rightPlane, bottomPlane, topPlane] = localRectClipPlanes(rect);
    expect(leftPlane!.distanceToPoint(new THREE.Vector3(99, -90, 0))).toBeLessThan(0);
    expect(rightPlane!.distanceToPoint(new THREE.Vector3(301, -90, 0))).toBeLessThan(0);
    expect(bottomPlane!.distanceToPoint(new THREE.Vector3(200, -131, 0))).toBeLessThan(0);
    expect(topPlane!.distanceToPoint(new THREE.Vector3(200, -49, 0))).toBeLessThan(0);
  });
});

describe('localRectClipPlanesInto', () => {
  const rect: Rect2 = { x: 1, y: 2, w: 3, h: 4 };

  it('writes the edges into the planes it gets', () => {
    const planes = localRectClipPlanes({ x: 9, y: 9, w: 9, h: 9 });
    expect(localRectClipPlanesInto(planes, rect)).toBe(planes);
    expect(planes).toEqual(localRectClipPlanes(rect));
  });

  it('straightens planes that a rotation turned (edge: a clip measured again)', () => {
    const planes = localRectClipPlanes(rect).map((plane) =>
      plane.applyMatrix4(new THREE.Matrix4().makeRotationZ(0.3))
    );
    expect(localRectClipPlanesInto(planes, rect)).toEqual(localRectClipPlanes(rect));
  });

  it('needs four planes (error)', () => {
    expect(() => localRectClipPlanesInto([], rect)).toThrow(TypeError);
  });
});

describe('worldClipRectInto', () => {
  const rect: Rect2 = { x: 0, y: 0, w: 322, h: 195 };

  function matrix(position: [number, number], scale: number): THREE.Matrix4 {
    return new THREE.Matrix4().compose(
      new THREE.Vector3(position[0], position[1], 0),
      new THREE.Quaternion(),
      new THREE.Vector3(scale, scale, 1)
    );
  }

  it('returns the rect unchanged under an identity transform', () => {
    expect(worldClipRectInto(blankRect(), { x: 100, y: 50, w: 200, h: 80 }, new THREE.Matrix4())).toEqual({
      x: 100,
      y: 50,
      w: 200,
      h: 80,
    });
  });

  it('resolves a scaled, translated anchor into absolute canvas pixels (+Y down)', () => {
    // The world group sits at Godot (600, 340); the anchor at local (79, 17)
    // scaled 1.25 lands at 600 + 98.75 and 340 + 21.25.
    const m = matrix([600, -340], 1.25).multiply(new THREE.Matrix4().makeTranslation(79, -17, 0));
    expect(worldClipRectInto(blankRect(), rect, m)).toEqual({ x: 698.75, y: 361.25, w: 402.5, h: 243.75 });
  });

  it('takes the corner extent under a mirrored scale rather than a negative size', () => {
    const mirrored = new THREE.Matrix4().compose(
      new THREE.Vector3(500, -100, 0),
      new THREE.Quaternion(),
      new THREE.Vector3(-1, 1, 1)
    );
    expect(worldClipRectInto(blankRect(), { x: 0, y: 0, w: 40, h: 20 }, mirrored)).toEqual({
      x: 460,
      y: 100,
      w: 40,
      h: 20,
    });
  });

  it('returns null when the transform rotates (error: no axis-aligned rect to quantize)', () => {
    const rotated = new THREE.Matrix4().makeRotationZ(0.3);
    expect(worldClipRectInto(blankRect(), rect, rotated)).toBeNull();
  });

  it('still resolves a rotation that is an exact multiple of a quarter turn', () => {
    const quarter = new THREE.Matrix4().makeRotationZ(Math.PI);
    const resolved = worldClipRectInto(blankRect(), { x: 0, y: 0, w: 40, h: 20 }, quarter);
    expect(resolved).not.toBeNull();
    expect(resolved!.x).toBeCloseTo(-40);
    expect(resolved!.y).toBeCloseTo(-20);
    expect(resolved!.w).toBeCloseTo(40);
    expect(resolved!.h).toBeCloseTo(20);
  });
});

describe('the clip rect between the canvas and its target', () => {
  const screen = { a: 2, b: 0, c: 0, d: 4, tx: 10, ty: -3 };

  it('scales and moves a canvas rect into target pixels', () => {
    expect(targetClipRectInto(blankRect(), { x: 1, y: 2, w: 3, h: 5 }, screen)).toEqual({
      x: 12,
      y: 5,
      w: 6,
      h: 20,
    });
  });

  it('stores the target rect in 32-bit floats, as Rect2 does', () => {
    const target = targetClipRectInto(blankRect(), { x: 0.1, y: 0, w: 1, h: 1 }, { ...screen, tx: 0 });
    expect(target!.x).toBe(Math.fround(0.2));
  });

  it('has no target rect under a turned view (edge: the caller keeps rotated planes)', () => {
    expect(
      targetClipRectInto(blankRect(), { x: 1, y: 2, w: 3, h: 5 }, { ...screen, b: 0.5, c: -0.5 })
    ).toBeNull();
  });

  it('keeps a positive size under a mirrored view', () => {
    const mirrored = { ...screen, a: -2 };
    const target = targetClipRectInto(blankRect(), { x: 1, y: 2, w: 3, h: 5 }, mirrored)!;
    expect(target).toEqual({ x: 2, y: 5, w: 6, h: 20 });
    expect(canvasClipRectInto(blankRect(), target, mirrored)).toEqual({ x: 1, y: 2, w: 3, h: 5 });
  });

  it.each([
    { x: 1, y: 2, w: 3, h: 5 },
    { x: -4, y: -8, w: 1, h: 2 },
    { x: 0, y: 0, w: 0, h: 0 },
  ])('returns %o to the canvas unchanged', (rect) => {
    expect(canvasClipRectInto(blankRect(), targetClipRectInto(blankRect(), rect, screen)!, screen)).toEqual(
      rect
    );
  });
});

describe('quantizeClipRectInto', () => {
  it('rounds position and size SEPARATELY, so the far edge is round(pos) + round(size)', () => {
    // renderer_canvas_cull.cpp: round(698.75) + round(402.5) = 699 + 403 = 1102,
    // a whole column past round(698.75 + 402.5) = 1101.
    const quantized = quantizeClipRectInto(blankRect(), { x: 698.75, y: 361.25, w: 402.5, h: 243.75 });
    expect(quantized).toEqual({ x: 699, y: 361, w: 403, h: 244 });
    expect(quantized.x + quantized.w).toBe(1102);
  });

  it('leaves a whole-pixel origin agreeing with a rounded edge for every size fraction', () => {
    for (const [w, edge] of [
      [500.25, 520],
      [500.5, 521],
      [500.75, 521],
    ]) {
      const quantized = quantizeClipRectInto(blankRect(), { x: 20, y: 20, w: w!, h: 10 });
      expect(quantized.x + quantized.w).toBe(edge);
    }
  });

  it('rounds halves AWAY FROM ZERO, not up (edge: a clipper hanging off the canvas)', () => {
    // JavaScript's Math.round(-10.5) is -10; std::round's is -11.
    expect(quantizeClipRectInto(blankRect(), { x: -10.5, y: -0.5, w: 5.5, h: 2.5 })).toEqual({
      x: -11,
      y: -1,
      w: 6,
      h: 3,
    });
  });

  it('collapses a sub-half-pixel size to nothing (edge: Godot skips the item outright)', () => {
    expect(quantizeClipRectInto(blankRect(), { x: 10, y: 10, w: 0.4, h: 0.4 })).toEqual({
      x: 10,
      y: 10,
      w: 0,
      h: 0,
    });
  });
});
