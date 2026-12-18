import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { surfaceLods } from '../../meshes/surfaceLods';
import { importedSurface } from './testing/importedSurface';
import type { SurfaceGlb } from './testing/surfaceGlb.mjs';
import measured from './importLods.godot.json';

type GodotVertices = { positions: number[][]; normals: number[][]; uvs: number[][] };
type GodotLod = { distance: number; indices: number[] };
type MeasuredCase = SurfaceGlb & { name: string; godot: { vertices: GodotVertices; lods: GodotLod[] } };

const cases = measured.cases as MeasuredCase[];

/** Six digits: our float32 lanes and Godot's nine-digit dump agree that far. */
const key = (lanes: number[]) => lanes.map((lane) => lane.toFixed(5)).join(',');

/** Each Godot vertex as the attributes it draws with, so two equal vertices count as one. */
function godotVertexKeys({ positions, normals, uvs }: GodotVertices): string[] {
  return positions.map((position, vertex) => key([...position, ...normals[vertex]!, ...(uvs[vertex] ?? [])]));
}

function ourVertexKeys(geometry: THREE.BufferGeometry): string[] {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  return Array.from({ length: position.count }, (_, vertex) =>
    key([
      position.getX(vertex),
      position.getY(vertex),
      position.getZ(vertex),
      normal.getX(vertex),
      normal.getY(vertex),
      normal.getZ(vertex),
      ...(uv ? [uv.getX(vertex), uv.getY(vertex)] : []),
    ])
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

    const lods = surfaceLods(geometry)![0]!;
    expect(lods.map((lod) => lod.count)).toEqual(surface.godot.lods.map((lod) => lod.indices.length));
    lods.forEach((lod, at) => expect(lod.edgeLength).toBeCloseTo(surface.godot.lods[at]!.distance, 6));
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
