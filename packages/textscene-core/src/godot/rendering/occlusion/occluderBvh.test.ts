import { describe, expect, it } from 'vitest';
import { buildOccluderBvh, OccluderBvh } from './occluderBvh';

/** A square of side 2 at depth `z`, facing +z, as two triangles. */
function square(z: number, centreX = 0): number[] {
  return [centreX - 1, -1, z, centreX + 1, -1, z, centreX + 1, 1, z, centreX - 1, 1, z];
}

function bvhOf(vertices: number[], indices: number[]): OccluderBvh {
  return new OccluderBvh(buildOccluderBvh(Float32Array.from(vertices), Uint32Array.from(indices), IDENTITY));
}

const FORWARD = [0, 0, -1] as const;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

describe('the occluder ray cast that stands in for Embree (raycast_occlusion_cull.cpp:500-509)', () => {
  it('gives the distance to the triangle a ray hits', () => {
    const bvh = bvhOf(square(-5), [0, 1, 2, 0, 2, 3]);
    expect(bvh.closestHit([0.2, 0.3, 0], FORWARD, 0, 100)).toBeCloseTo(5, 6);
  });

  it('gives the far distance to a ray that hits nothing', () => {
    const bvh = bvhOf(square(-5), [0, 1, 2, 0, 2, 3]);
    expect(bvh.closestHit([3, 0, 0], FORWARD, 0, 100)).toBe(100);
  });

  it('hits a triangle from its back face', () => {
    const bvh = bvhOf(square(-5), [0, 2, 1, 0, 3, 2]);
    expect(bvh.closestHit([0.2, 0.3, 0], FORWARD, 0, 100)).toBeCloseTo(5, 6);
  });

  it('gives the nearest of two triangles on the ray', () => {
    const bvh = bvhOf([...square(-9), ...square(-4)], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    expect(bvh.closestHit([0, 0, 0], FORWARD, 0, 100)).toBeCloseTo(4, 6);
  });

  it('passes a triangle nearer than the ray start', () => {
    const bvh = bvhOf([...square(-9), ...square(-4)], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    expect(bvh.closestHit([0, 0, 0], FORWARD, 6, 100)).toBeCloseTo(9, 6);
  });

  it('hits a triangle edge from a ray in the plane of its box face', () => {
    const bvh = bvhOf([0, -1, -5, 2, -1, -5, 0, 1, -5], [0, 1, 2]);
    expect(bvh.closestHit([0, 0, 0], FORWARD, 0, 100)).toBeCloseTo(5, 6);
  });

  it('finds the same hits as testing every triangle alone', () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 20 - 10;
    const triangles = 300;
    const vertices = Array.from({ length: triangles * 9 }, random);
    const bvh = bvhOf(
      vertices,
      Array.from({ length: triangles * 3 }, (_, i) => i)
    );
    const alone = Array.from({ length: triangles }, (_, t) =>
      bvhOf(vertices.slice(t * 9, t * 9 + 9), [0, 1, 2])
    );
    for (let ray = 0; ray < 100; ray++) {
      const origin = [random() / 2, random() / 2, 30] as const;
      const direction = [random() / 40, random() / 40, -1];
      const length = Math.hypot(...direction);
      const unit = direction.map((d) => d / length) as [number, number, number];
      const nearest = Math.min(...alone.map((one) => one.closestHit(origin, unit, 0, 100)));
      expect(bvh.closestHit(origin, unit, 0, 100)).toBeCloseTo(nearest, 5);
    }
  });

  it('places the triangles by the transform', () => {
    const shifted = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -3, 1];
    const bvh = new OccluderBvh(
      buildOccluderBvh(Float32Array.from(square(-5)), Uint32Array.from([0, 1, 2, 0, 2, 3]), shifted)
    );
    expect(bvh.closestHit([0.2, 0.3, 0], FORWARD, 0, 100)).toBeCloseTo(8, 6);
  });
});
