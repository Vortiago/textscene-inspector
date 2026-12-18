import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeArrayMeshTres } from '../../testing/decodeArrayMeshTres';
import { godotSurfacesGeometry } from '../godotSurface';
import { surfaceLods } from '../surfaceLods';
import godot from './testing/lodSphere/lodSphere.godot.json';

const tres = readFileSync(join(import.meta.dirname, 'testing/lodSphere/lodSphere.tres'), 'utf8');

describe("an ArrayMesh's stored LODs", () => {
  it('decode to the LODs Godot saved', () => {
    const [surface] = decodeArrayMeshTres(tres, 'res://lodSphere.tres').surfaces;

    expect(surface!.lods!.map((lod) => Array.from(lod.indices))).toEqual(
      godot.lods.map((lod) => lod.indices)
    );
    expect(surface!.lods!.map((lod) => lod.edgeLength)).toEqual(
      godot.lods.map((lod) => Math.fround(lod.edgeLength))
    );
  });

  it('follow the full surface in the index buffer, in three winding', () => {
    const [surface] = decodeArrayMeshTres(tres, 'res://lodSphere.tres').surfaces;
    const geometry = godotSurfacesGeometry([surface!]);
    const coarsest = surfaceLods(geometry)![0]!.at(-1)!;
    const index = geometry.getIndex()!;

    expect(geometry.drawRange.count).toBe(surface!.indices.length);
    expect(coarsest.start).toBe(index.count - coarsest.count);
    const godotCoarsest = godot.lods.at(-1)!.indices;
    expect([
      index.getX(coarsest.start),
      index.getX(coarsest.start + 1),
      index.getX(coarsest.start + 2),
    ]).toEqual([godotCoarsest[0], godotCoarsest[2], godotCoarsest[1]]);
  });
});
