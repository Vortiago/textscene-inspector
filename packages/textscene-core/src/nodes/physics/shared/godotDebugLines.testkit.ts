/**
 * Shapes and the debug-line vertices Godot 4.6.3 gives for each, read back from `get_debug_mesh()`.
 * The shape tests and the CollisionShape3D gizmo tests share them. A ConvexPolygonShape3D case keeps
 * Godot's edge order, so compare its edges as a set.
 */

import type { Shape3DClass, Shape3DResource } from '../../../resources/shapes/shape3d';
import fixture from './godotDebugLines.fixture.json';

export interface GodotDebugLinesCase {
  name: string;
  shape: Shape3DResource;
  /** Flat `x, y, z` vertices, two per segment, in Godot's order. */
  lines: number[];
  /** Three corners per triangle, in Godot's winding. Absent where the mesh is too large to list. */
  faces?: number[];
}

interface FixtureEntry extends Omit<GodotDebugLinesCase, 'shape'> {
  type: Shape3DClass;
  data: Record<string, string>;
}

/** The measured cases of one shape type. */
export function godotDebugLinesFor(type: Shape3DClass): GodotDebugLinesCase[] {
  // The JSON import types `data` as a union of object shapes, which no string record accepts.
  const entries = fixture as unknown as FixtureEntry[];
  return entries
    .filter((entry) => entry.type === type)
    .map(({ name, data, lines, faces }) => ({ name, shape: { type, data }, lines, faces }));
}

/** The measured cases of one shape type that list their faces. */
export function godotDebugFacesFor(
  type: Shape3DClass
): { name: string; shape: Shape3DResource; faces: number[] }[] {
  return godotDebugLinesFor(type).flatMap(({ name, shape, faces }) =>
    faces ? [{ name, shape, faces }] : []
  );
}

/** The segments of flat `lines` as a sorted list of undirected edges, so a test ignores the order. */
export function undirectedEdges(lines: ArrayLike<number>): string[] {
  const vertices: string[] = [];
  for (let i = 0; i + 2 < lines.length; i += 3) {
    const [x, y, z] = [lines[i]!, lines[i + 1]!, lines[i + 2]!];
    vertices.push([x, y, z].map((value) => (value + 0).toFixed(4)).join(' '));
  }
  const edges: string[] = [];
  for (let i = 0; i + 1 < vertices.length; i += 2)
    edges.push([vertices[i], vertices[i + 1]].sort().join(' | '));
  return edges.sort();
}

/** The area vector of the triangle at `start`, along its counter-clockwise normal. */
function areaVector(faces: ArrayLike<number>, start: number): [number, number, number] {
  const edge = (corner: number) =>
    [0, 1, 2].map((axis) => faces[start + corner * 3 + axis]! - faces[start + axis]!) as [
      number,
      number,
      number,
    ];
  const [[ux, uy, uz], [vx, vy, vz]] = [edge(1), edge(2)];
  return [(uy * vz - uz * vy) / 2, (uz * vx - ux * vz) / 2, (ux * vy - uy * vx) / 2];
}

/** The area drawn towards each direction, sorted, so a test ignores how a flat face is split. */
export function areaByFacing(faces: ArrayLike<number>): string[] {
  const areas = new Map<string, number>();
  for (let start = 0; start < faces.length; start += 9) {
    const vector = areaVector(faces, start);
    const area = Math.hypot(...vector);
    if (area === 0) continue;
    const facing = vector.map((axis) => (axis / area + 0).toFixed(3)).join(' ');
    areas.set(facing, (areas.get(facing) ?? 0) + area);
  }
  return [...areas].map(([facing, area]) => `${facing}: ${area.toFixed(3)}`).sort();
}

/** The triangle count, the total area and the volume of closed `faces`, negative for clockwise fronts. */
export function solidOf(faces: ArrayLike<number>): { triangles: number; area: number; volume: number } {
  let area = 0;
  let volume = 0;
  for (let start = 0; start < faces.length; start += 9) {
    const vector = areaVector(faces, start);
    area += Math.hypot(...vector);
    volume += vector.reduce((sum, axis, index) => sum + (axis * faces[start + index]!) / 3, 0);
  }
  return { triangles: faces.length / 9, area, volume };
}
