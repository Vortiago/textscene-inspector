import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { DirectionalLightTerm, LightShadowTerm, PointLightTerm } from './CanvasLight2D';
import type { ShadowedLight } from './lightRows';
import { lightRectTest, type Quad2 } from './shadowCasterEdges';
import type { ShadowOccluder } from '../../shaders/canvas/canvasShadowAtlas';
import { directionalOccludersInto, pointOccludersInto, type FrameOccluder } from './shadowCulls';

const SHADOW: LightShadowTerm = {
  enabled: true,
  itemCullMask: 0b01,
  color: { r: 0, g: 0, b: 0, a: 1 },
  filter: 0,
  filterSmooth: 0,
};
const IDENTITY = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const CLIP = { x: 0, y: 0, w: 100, h: 100 };

function box(minX: number, minY: number, maxX: number, maxY: number): Quad2 {
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

function occluder(bounds: Quad2, lightMask = 0b01): FrameOccluder {
  return { geometry: new THREE.BufferGeometry(), cullMode: 0, onScreen: IDENTITY, lightMask, bounds };
}

const point: Extract<ShadowedLight, { kind: 'point' }> = {
  kind: 'point',
  onScreen: IDENTITY,
  radius: 10,
  rect: box(0, 0, 10, 10),
  term: { shadow: SHADOW } as PointLightTerm,
};

function directional(
  c: number,
  d: number,
  maxDistance: number
): Extract<ShadowedLight, { kind: 'directional' }> {
  return {
    kind: 'directional',
    onScreen: { ...IDENTITY, c, d },
    term: { shadow: SHADOW, maxDistance } as DirectionalLightTerm,
  };
}

describe('pointOccludersInto', () => {
  it('rewrites the same ordered list through overlapping, disjoint and empty inputs', () => {
    const out = [99];
    const touching = occluder(box(10, 1, 11, 9));
    const outside = occluder(box(10.00001, 1, 14, 9));
    const flat = occluder(box(9, 8, 9, 8));
    expect(pointOccludersInto(out, point, [touching, outside, flat])).toBe(out);
    expect(out).toEqual([0, 2]);
    expect(pointOccludersInto(out, point, [outside])).toEqual([]);
    expect(pointOccludersInto(out, point, [flat, touching])).toEqual([0, 1]);
    expect(pointOccludersInto(out, point, [])).toEqual([]);
  });

  it('keeps a turned corner on a reversed light rect and drops a near miss inside its world box', () => {
    const corner = (x: number) =>
      occluder([
        { x, y: 10 },
        { x: x - 1, y: 11 },
        { x, y: 12 },
        { x: x + 1, y: 11 },
      ]);
    const light = { ...point, rect: box(10, 10, 0, 0) };
    expect(pointOccludersInto([], light, [corner(10 + 1e-8), corner(10)])).toEqual([1]);
  });

  it('agrees with the point shadow map on skewed, mirrored and invalid bounds', () => {
    const occluders = Array.from({ length: 128 }, (_, i) => {
      const x = (i % 16) * 1.25 - 5;
      const y = Math.floor(i / 16) * 2.5 - 4;
      const a = Math.sin(i) * 2;
      const b = Math.cos(i) * 3;
      const c = i % 2 ? 2 : -2;
      return occluder(
        [
          { x, y },
          { x: x + a, y: y + b },
          { x: x + a + c, y: y + b + 1 },
          { x: x + c, y: y + 1 },
        ],
        (i % 3) + 1
      );
    });
    occluders.push(occluder(box(NaN, 0, 9, 9)), occluder(box(1, -Infinity, 3, 7)));
    const out: number[] = [];
    for (const minX of [-10.33, 0, 2, 9.9375, 30, Infinity, NaN]) {
      const light = { ...point, rect: box(minX, 0, 10, 10) };
      const inRect = lightRectTest({ minX, minY: 0, maxX: 10, maxY: 10 });
      const expected: number[] = [];
      occluders.forEach(({ bounds, lightMask }, index) => {
        if ((lightMask & SHADOW.itemCullMask) !== 0 && inRect(bounds)) expected.push(index);
      });
      expect(pointOccludersInto(out, light, occluders)).toEqual(expected);
    }
  });

  it("takes the occluders whose mask meets the shadow mask and whose bounds meet the light's rect", () => {
    const occluders = [
      occluder(box(5, 5, 6, 6)),
      occluder(box(5, 5, 6, 6), 0b10),
      occluder(box(20, 20, 30, 30)),
    ];
    expect(pointOccludersInto([], point, occluders)).toEqual([0]);
  });
});

function directionalOccluders(
  ...args: [Parameters<typeof directionalOccludersInto>[1], typeof CLIP, FrameOccluder[]]
) {
  return [...directionalOccludersInto([], ...args)];
}

describe('directionalOccludersInto', () => {
  // A light down +y: the view swept back toward the light reaches above it, not below.
  const above = occluder(box(40, -60, 60, -40));
  const below = occluder(box(40, 140, 60, 160));

  it('takes an occluder between the light and the view, within max_distance', () => {
    expect(directionalOccluders(directional(0, 2, 100), CLIP, [above, below])).toEqual([above]);
  });

  it('drops an occluder past max_distance', () => {
    expect(directionalOccluders(directional(0, 1, 30), CLIP, [above])).toEqual([]);
  });

  it('drops an occluder whose mask misses the shadow mask', () => {
    expect(directionalOccluders(directional(0, 1, 100), CLIP, [occluder(above.bounds, 0b10)])).toEqual([]);
  });

  it('culls with the view alone for a light with a zero axis', () => {
    const inside = occluder(box(40, 40, 60, 60));
    expect(directionalOccluders(directional(0, 0, 100), CLIP, [inside, above])).toEqual([inside]);
  });

  it('sweeps from where the clip lies, not from the origin', () => {
    const left = occluder(box(-160, 40, -140, 60));
    const offset = { ...CLIP, x: -200 };
    expect(directionalOccluders(directional(0, 0, 100), offset, [left])).toEqual([left]);
  });

  it('writes into the array it is given, dropping what an earlier cull left there (edge case)', () => {
    const out: ShadowOccluder[] = [below, below, below];
    expect(directionalOccludersInto(out, directional(0, 2, 100), CLIP, [above, below])).toBe(out);
    expect(out).toEqual([above]);
  });
});
