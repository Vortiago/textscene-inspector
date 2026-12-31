import { describe, expect, it } from 'vitest';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { convexDebugMesh } from './convexDebugMesh';
import {
  areaByFacing,
  godotDebugFacesFor,
  godotDebugLinesFor,
  solidOf,
  undirectedEdges,
} from './godotDebugLines.testkit';
import { decodeConvexPolygonShape3D } from '../../../resources/shapes/convexpolygonshape3d';

/** `count` points in a box of `sides` from `corner` on each axis. Each run draws the same ones. */
function cloudOf(count: number, sides: readonly number[], corner: number, seed: number): Float32Array {
  let state = seed;
  return Float32Array.from({ length: count * 3 }, (_, index) => {
    state = (state * 48271) % 2147483647;
    return corner + (state / 2147483647) * sides[index % 3]!;
  });
}

describe('convexDebugMesh', () => {
  it.each(godotDebugLinesFor('ConvexPolygonShape3D'))(
    'draws the hull edges Godot draws for $name',
    ({ shape, lines }) => {
      const { points } = decodeConvexPolygonShape3D(shape.data);
      expect(undirectedEdges(convexDebugMesh(points, ConvexGeometry).lines)).toEqual(undirectedEdges(lines));
    }
  );

  it.each(godotDebugFacesFor('ConvexPolygonShape3D'))(
    'fills the hull faces Godot fills for $name, wound as Godot winds them',
    ({ shape, faces }) => {
      const { points } = decodeConvexPolygonShape3D(shape.data);
      const drawn = convexDebugMesh(points, ConvexGeometry).faces;
      expect(areaByFacing(drawn)).toEqual(areaByFacing(faces));
      expect(solidOf(drawn).volume).toBeCloseTo(solidOf(faces).volume, 3);
    }
  );

  it('draws nothing for a single point, as Godot needs two', () => {
    const { lines, faces } = convexDebugMesh(new Float32Array([1, 2, 3]), ConvexGeometry);
    expect([lines, faces]).toEqual([new Float32Array(0), new Float32Array(0)]);
  });

  it('drops a point that is not finite and still draws the finite ones, without a crash (edge case)', () => {
    const points = new Float32Array([0, 0, 0, 1, 0, 0, Number.NaN, 0, 0]);
    expect(undirectedEdges(convexDebugMesh(points, ConvexGeometry).lines)).toEqual(
      undirectedEdges([0, 0, 0, 1, 0, 0])
    );
  });

  // At 1e-7 the floats of a thin side collapse, and three's hull reads a missing vertex.
  it.each([
    [1e-2, 0],
    [1e-4, 0],
    [1e-6, 0],
    [1e-4, 10],
    [1e-6, 10],
    [1e-7, 10],
  ])('draws every cloud with sides of %d at %d', (side, corner) => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const count = 4 + (seed % 12);
      const slab = cloudOf(count, [1, side, 1], corner, seed);
      const needle = cloudOf(count, [1, side, side], corner, seed);
      for (const points of [slab, needle]) {
        expect(convexDebugMesh(points, ConvexGeometry).lines.length).toBeGreaterThan(0);
      }
    }
  });
});
