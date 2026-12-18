import * as THREE from 'three';
import { minOf } from '../../godot/math/extremes.js';

/** One LOD of a surface as Godot's arrays hold it: front faces clockwise. */
export interface GodotLod {
  /** Godot's `edge_length`: the LOD's error, in the mesh's own units. */
  readonly edgeLength: number;
  readonly indices: ArrayLike<number>;
}

/** One LOD of one surface (`mesh_storage.h:479`). */
export interface SurfaceLod {
  /** Godot's `edge_length`: the LOD's error, in the mesh's own units. */
  readonly edgeLength: number;
  /** Its first index in the geometry's index buffer. */
  readonly start: number;
  readonly count: number;
}

const SURFACE_LODS = 'godotSurfaceLods';

/**
 * The LODs of each surface of `geometry`, in draw group order, finest first, or undefined for none.
 * @perFrame
 */
export function surfaceLods(geometry: THREE.BufferGeometry): readonly (readonly SurfaceLod[])[] | undefined {
  return geometry.userData[SURFACE_LODS] as readonly (readonly SurfaceLod[])[] | undefined;
}

/**
 * The indices of the full surfaces, which the LODs follow: a draw with no LOD pick reads only these.
 * @canonical The index count of a geometry's full surfaces, without its mesh LODs
 */
export function fullIndexCount(geometry: THREE.BufferGeometry): number {
  const count = geometry.getIndex()?.count ?? 0;
  const lodStarts =
    surfaceLods(geometry)
      ?.flat()
      .map((lod) => lod.start) ?? [];
  return Math.min(count, minOf(lodStarts));
}

/** Keeps only `surface`'s LODs on a geometry that draws that one surface of its source alone. */
export function keepSurfaceLods(geometry: THREE.BufferGeometry, surface: number): void {
  const table = surfaceLods(geometry)?.[surface];
  if (table) geometry.userData[SURFACE_LODS] = [table];
  else delete geometry.userData[SURFACE_LODS];
}

/**
 * Each surface's LODs go after the full surfaces, which the draw range keeps to.
 *
 * @canonical The mesh LODs of a geometry's surfaces, after its full index list
 */
export function appendSurfaceLods(
  geometry: THREE.BufferGeometry,
  lods: readonly (readonly GodotLod[])[],
  vertexStarts: readonly number[]
): void {
  const index = geometry.getIndex();
  if (!index) throw new Error('expected an indexed geometry to append LODs to, got one without indices');
  const lodIndexCount = lods.flat().reduce((count, lod) => count + lod.indices.length, 0);
  const vertexCount = geometry.getAttribute('position').count;
  const indices =
    vertexCount > 0xffff
      ? new Uint32Array(index.count + lodIndexCount)
      : new Uint16Array(index.count + lodIndexCount);
  indices.set(index.array as ArrayLike<number>);
  let start = index.count;
  const tables = lods.map((surface, at) =>
    surface.map((lod) => {
      writeInThreeWinding(indices, start, lod.indices, vertexStarts[at] ?? 0);
      const entry = { edgeLength: lod.edgeLength, start, count: lod.indices.length };
      start += lod.indices.length;
      return entry;
    })
  );
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, index.count);
  geometry.userData[SURFACE_LODS] = tables;
}

/** Godot fronts triangles clockwise and three counter-clockwise, so each triangle's last two corners swap. */
function writeInThreeWinding(
  target: Uint16Array | Uint32Array,
  start: number,
  indices: ArrayLike<number>,
  vertexStart: number
): void {
  for (let i = 0; i + 2 < indices.length; i += 3) {
    target[start + i] = indices[i]! + vertexStart;
    target[start + i + 1] = indices[i + 2]! + vertexStart;
    target[start + i + 2] = indices[i + 1]! + vertexStart;
  }
}
