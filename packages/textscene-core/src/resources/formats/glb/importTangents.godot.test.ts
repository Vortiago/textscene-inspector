import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { shapeTangentsOf } from '../../../shaders/spatial/shapeTangents';
import { importedSurface } from './testing/importedSurface';
import type { SurfaceGlb } from './testing/surfaceGlb.mjs';
import measured from './importTangents.godot.json';

/** Godot stores a tangent in 16-bit octahedral lanes, so it reads back this far from the float. */
const OCTAHEDRAL_TOLERANCE = 2e-4;

type MeasuredVertex = { position: number[]; uv: number[]; tangent: number[] };
type MeasuredCase = SurfaceGlb & {
  name: string;
  uvs: number[];
  vertices: MeasuredVertex[];
  shapeTangents: number[][];
};

const cases = measured.cases as MeasuredCase[];

/** The vertex of `surface` that Godot's vertex stands for: Godot welds and reorders the vertices. */
function vertexOf(surface: MeasuredCase, { position, uv }: MeasuredVertex): number {
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  const count = surface.positions.length / 3;
  for (let vertex = 0; vertex < count; vertex++) {
    const lanes = [0, 1, 2].every((lane) => near(surface.positions[vertex * 3 + lane]!, position[lane]!));
    if (lanes && near(surface.uvs[vertex * 2]!, uv[0]!) && near(surface.uvs[vertex * 2 + 1]!, uv[1]!))
      return vertex;
  }
  throw new Error(`expected a vertex at ${position} with UV ${uv}, found none`);
}

/** Our imported tangents, four lanes a vertex, against Godot's, row by row. */
function expectGodotTangents(
  measuredCase: MeasuredCase,
  tangents: (vertex: number) => number[],
  godot: number[][]
) {
  measuredCase.vertices.forEach((vertex, row) => {
    const ours = tangents(vertexOf(measuredCase, vertex));
    const theirs = godot[row]!;
    expect(Math.max(...ours.slice(0, 3).map((lane, index) => Math.abs(lane - theirs[index]!)))).toBeLessThan(
      OCTAHEDRAL_TOLERANCE
    );
    expect(ours[3]).toBe(theirs[3]);
  });
}

function baseTangent(geometry: THREE.BufferGeometry, vertex: number): number[] {
  const tangent = geometry.getAttribute('tangent');
  return [0, 1, 2, 3].map((lane) => tangent.getComponent(vertex, lane));
}

/** The shape's offsets on the base's tangent, which also holds the binormal's sign the shape draws with. */
function shapeTangent(geometry: THREE.BufferGeometry, shape: number, vertex: number): number[] {
  const offsets = shapeTangentsOf(geometry)![shape]!;
  return baseTangent(geometry, vertex).map((lane, index) =>
    index < 3 ? lane + offsets.getComponent(vertex, index) : lane
  );
}

describe.each(cases)('the imported tangents of $name', (surface) => {
  it("match Godot's import", async () => {
    const { geometry } = await importedSurface(surface);

    expectGodotTangents(
      surface,
      (vertex) => baseTangent(geometry, vertex),
      surface.vertices.map((vertex) => vertex.tangent)
    );
  });

  it.each((surface.targets ?? []).map((_, shape) => ({ shape })))(
    "match Godot's import for shape $shape",
    async ({ shape }) => {
      const { geometry } = await importedSurface(surface);
      const tangents = surface.shapeTangents[shape]!;

      expectGodotTangents(
        surface,
        (vertex) => shapeTangent(geometry, shape, vertex),
        surface.vertices.map((_, row) => tangents.slice(row * 4, row * 4 + 4))
      );
    }
  );
});
