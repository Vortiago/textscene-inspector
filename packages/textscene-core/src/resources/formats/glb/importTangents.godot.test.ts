/**
 * The tangents Godot 4.6.3's glTF import gives a surface without them, against `importTangents.godot.json`.
 * Regenerate it with `testing/importTangents/measure.mjs`.
 */

import { describe, expect, it } from 'vitest';
import { generatedTangents, type GltfTriangleSurface } from './importTangents';
import measured from './importTangents.godot.json';

/** Godot stores a tangent in 16-bit octahedral lanes, so it reads back this far from the float. */
const OCTAHEDRAL_TOLERANCE = 2e-4;

type MeasuredVertex = { position: number[]; uv: number[]; tangent: number[] };
type MeasuredCase = GltfTriangleSurface & {
  name: string;
  targets?: { POSITION?: number[]; NORMAL?: number[] }[];
  vertices: MeasuredVertex[];
  shapeTangents: number[][];
};

const cases = measured.cases as MeasuredCase[];

/** The vertex of `surface` that Godot's vertex stands for: Godot welds and reorders the vertices. */
function vertexOf(surface: GltfTriangleSurface, { position, uv }: MeasuredVertex): number {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  const count = surface.positions.length / 3;
  for (let vertex = 0; vertex < count; vertex++) {
    const lanes = [0, 1, 2].every((lane) => near(surface.positions[vertex * 3 + lane]!, position[lane]!));
    if (lanes && near(surface.uvs[vertex * 2]!, uv[0]!) && near(surface.uvs[vertex * 2 + 1]!, uv[1]!))
      return vertex;
  }
  throw new Error(`expected a vertex at ${position} with UV ${uv}, found none`);
}

/** Our tangents of `surface`, which is `base` or one of its shapes, against Godot's, row by row. */
function expectGodotTangents(
  base: GltfTriangleSurface,
  surface: GltfTriangleSurface,
  vertices: MeasuredVertex[],
  godot: number[][]
) {
  const tangents = generatedTangents(surface);
  vertices.forEach((vertex, row) => {
    const start = vertexOf(base, vertex) * 4;
    const ours = Array.from(tangents.subarray(start, start + 4));
    const theirs = godot[row]!;
    expect(Math.max(...ours.slice(0, 3).map((lane, index) => Math.abs(lane - theirs[index]!)))).toBeLessThan(
      OCTAHEDRAL_TOLERANCE
    );
    expect(ours[3]).toBe(theirs[3]);
  });
}

/** A shape's surface as the import builds it: the base moved by each glTF offset (`gltf_document.cpp:1813-1854`). */
function shapeSurface(base: GltfTriangleSurface, target: NonNullable<MeasuredCase['targets']>[number]) {
  const moved = (values: ArrayLike<number>, offsets?: number[]) =>
    Array.from(values, (value, lane) => value + (offsets?.[lane] ?? 0));
  return {
    ...base,
    positions: moved(base.positions, target.POSITION),
    normals: moved(base.normals, target.NORMAL),
  };
}

describe.each(cases)('the tangents of $name', (surface) => {
  it("match Godot's import", () => {
    expectGodotTangents(
      surface,
      surface,
      surface.vertices,
      surface.vertices.map((vertex) => vertex.tangent)
    );
  });

  it.each((surface.targets ?? []).map((target, shape) => ({ target, shape })))(
    "match Godot's import for shape $shape",
    ({ target, shape }) => {
      const tangents = surface.shapeTangents[shape]!;
      expectGodotTangents(
        surface,
        shapeSurface(surface, target),
        surface.vertices,
        surface.vertices.map((_, row) => tangents.slice(row * 4, row * 4 + 4))
      );
    }
  );
});
