import { describe, expect, it } from 'vitest';
import { shapeDebugFaces } from './shapeDebugFaces';
import { godotDebugFacesFor, solidOf } from './godotDebugLines.testkit';
import type { Shape3DClass, Shape3DResource } from '../../../resources/shapes/shape3d';

describe.each<Shape3DClass>([
  'BoxShape3D',
  'ConcavePolygonShape3D',
  'WorldBoundaryShape3D',
  'HeightMapShape3D',
  'SeparationRayShape3D',
])('%s debug faces', (type) => {
  it.each(godotDebugFacesFor(type))('match Godot for $name', ({ shape, faces }) => {
    const drawn = shapeDebugFaces(shape)!;
    expect(drawn).toHaveLength(faces.length);
    faces.forEach((value, index) => expect(drawn[index]).toBeCloseTo(value, 3));
  });
});

/** Read back from `get_debug_mesh()` of Godot 4.6.3. */
const ROUND_SHAPES: { shape: Shape3DResource; triangles: number; area: number; volume: number }[] = [
  {
    shape: { type: 'SphereShape3D', data: { radius: '2' } },
    triangles: 2112,
    area: 50.0475,
    volume: -33.22,
  },
  {
    shape: { type: 'CylinderShape3D', data: { height: '3', radius: '0.75' } },
    triangles: 384,
    area: 17.6261,
    volume: -5.2674,
  },
  {
    shape: { type: 'CapsuleShape3D', data: { height: '1.8', radius: '0.4' } },
    triangles: 1728,
    area: 4.5058,
    volume: -0.7638,
  },
  {
    shape: { type: 'CapsuleShape3D', data: { height: '0.5', radius: '1' } },
    triangles: 1728,
    area: 0.7799,
    volume: -0.0645,
  },
];

describe('shapeDebugFaces', () => {
  it.each(ROUND_SHAPES)(
    'closes $shape.type with the triangles of Godot, fronts clockwise',
    ({ shape, ...expected }) => {
      const drawn = solidOf(shapeDebugFaces(shape)!);
      expect(drawn.triangles).toBe(expected.triangles);
      expect(drawn.area).toBeCloseTo(expected.area, 3);
      expect(drawn.volume).toBeCloseTo(expected.volume, 3);
    }
  );

  it('leaves a convex shape to the lazy hull', () => {
    expect(shapeDebugFaces({ type: 'ConvexPolygonShape3D', data: {} })).toBeNull();
  });

  it('drops the corners after the last whole triangle of a concave soup', () => {
    const data = 'PackedVector3Array(0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5)';
    expect(shapeDebugFaces({ type: 'ConcavePolygonShape3D', data: { data } })).toHaveLength(9);
  });
});
