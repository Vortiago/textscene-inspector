import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { surfaceLods } from '../../meshes/surfaceLods';
import { importedSurface } from './testing/importedSurface';
import type { SurfaceGlb } from './testing/surfaceGlb.mjs';
import measured from './importLods.godot.json';

type GodotVertices = { positions: number[][]; normals: number[][]; uvs: number[][]; colors: number[][] };
type GodotLod = { distance: number; indices: number[] };
type MeasuredCase = SurfaceGlb & { name: string; godot: { vertices: GodotVertices; lods: GodotLod[] } };

const cases = measured.cases as MeasuredCase[];

/** Five decimals, with a lane that rounds to zero unsigned: float32 lanes and Godot's dump agree that far. */
const key = (lanes: number[]) => lanes.map((lane) => (Math.abs(lane) < 5e-6 ? 0 : lane).toFixed(5)).join(',');

/** Each Godot vertex as the attributes it draws with, so two equal vertices count as one. */
function godotVertexKeys({ positions, normals, uvs, colors }: GodotVertices): string[] {
  return positions.map((position, vertex) =>
    key([...position, ...(normals[vertex] ?? []), ...(uvs[vertex] ?? []), ...(colors[vertex] ?? [])])
  );
}

function ourVertexKeys(geometry: THREE.BufferGeometry): string[] {
  const attributes = ['position', 'normal', 'uv', 'color'].flatMap(
    (name) => geometry.getAttribute(name) ?? []
  );
  return Array.from({ length: geometry.getAttribute('position').count }, (_, vertex) =>
    key(
      attributes.flatMap((attribute) =>
        Array.from({ length: attribute.itemSize }, (_, lane) => attribute.getComponent(vertex, lane))
      )
    )
  );
}

/** The triangles of `lod` in Godot's winding: Godot's import swaps each triangle's last two corners. */
function ourLodTriangles(geometry: THREE.BufferGeometry, lod: number): number[] {
  const { start, count } = surfaceLods(geometry)![0]![lod]!;
  const index = geometry.getIndex()!;
  const triangles: number[] = [];
  for (let corner = start; corner < start + count; corner += 3)
    triangles.push(index.getX(corner), index.getX(corner + 2), index.getX(corner + 1));
  return triangles;
}

describe.each(cases)("the LODs Godot's import gives $name", (surface) => {
  it('have the same count and distances', async () => {
    const { geometry } = await importedSurface(surface);

    const lods = surfaceLods(geometry)?.[0] ?? [];
    expect(lods.map((lod) => lod.count)).toEqual(surface.godot.lods.map((lod) => lod.indices.length));
    // Relative, to five digits: Godot rounds a skin's rest pose in float transforms.
    lods.forEach((lod, at) => expect(lod.edgeLength / surface.godot.lods[at]!.distance).toBeCloseTo(1, 5));
  });

  it.each(surface.godot.lods.map((_, lod) => ({ lod })))(
    'draw the same triangles at LOD $lod',
    async ({ lod }) => {
      const { geometry } = await importedSurface(surface);
      const ours = ourVertexKeys(geometry);
      const godot = godotVertexKeys(surface.godot.vertices);

      expect(ourLodTriangles(geometry, lod).map((vertex) => ours[vertex])).toEqual(
        surface.godot.lods[lod]!.indices.map((vertex) => godot[vertex])
      );
    }
  );
});
