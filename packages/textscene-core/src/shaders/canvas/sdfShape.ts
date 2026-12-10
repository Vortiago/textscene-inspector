import * as THREE from 'three';
import type { Transform2DColumns } from '../../godot/math/transform2d.js';
import { triangulatePolygon } from '../../godot/math/triangulate.js';
import type { Vector2 } from '../../godot/math/vector.js';
import { rectangularLines } from './rectangularLines.js';

/** An occluder's triangles, or an open polygon's edges as Vulkan's line rectangles (`:1396-1415`). */
export interface SdfShape {
  readonly geometry: THREE.BufferGeometry;
  readonly isLines: boolean;
}

/** What a canvas draw reads of its canvas's SDF: the texture, null while none is drawn, and its oversize. */
export interface CanvasSdfRead {
  readonly texture: THREE.Texture | null;
  readonly oversize: number;
}

/** A LightOccluder2D with `sdf_collision` in one render: its shape and `xform_cache` in viewport pixels. */
export interface SdfOccluder {
  readonly shape: SdfShape;
  readonly onScreen: Transform2DColumns;
}

/** The SDF shape of `polygons`, or null where Godot keeps none: no point, or no triangulation. */
export function sdfShape(polygons: readonly (readonly Vector2[])[], isClosed: boolean): SdfShape | null {
  const indices: number[] = [];
  const vertices: number[] = [];
  for (const points of polygons) {
    const first = vertices.length / 3;
    for (const index of isClosed ? triangulatePolygon(points) : openEdgeIndices(points.length))
      indices.push(first + index);
    for (const { x, y } of points) vertices.push(x, y, 0);
  }
  if (indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('vertex', new THREE.BufferAttribute(new Float32Array(vertices), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
  if (isClosed) return { geometry, isLines: false };
  const rectangles = rectangularLines(geometry);
  geometry.dispose();
  return { geometry: rectangles, isLines: true };
}

/** Each point to the next, the last back to the first, as Godot draws an open polygon's lines. */
function openEdgeIndices(count: number): number[] {
  return Array.from({ length: count * 2 }, (_, at) => (at % 2 === 0 ? at / 2 : ((at - 1) / 2 + 1) % count));
}
