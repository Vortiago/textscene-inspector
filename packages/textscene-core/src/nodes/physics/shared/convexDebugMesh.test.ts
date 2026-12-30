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
});
