/**
 * A mesh's geometry as the 2D canvas draws it. Godot's canvas reads each vertex's x and y, the
 * UV and the colour, and drops z, the normal and the tangent
 * (`servers/rendering/renderer_rd/shaders/canvas.glsl:8,172-181`).
 */

import * as THREE from 'three';
import { copyDrawnPrimitive } from '../../resources/meshes/godotSurface';
import { fullIndexCount } from '../../resources/meshes/surfaceLods';
import { surfaceStartsOf } from '../../shaders/spatial/meshAttributes';
import type { SurfacedPart } from './meshContent';

/** The attributes the canvas reads beside the position. */
const CANVAS_ATTRIBUTES = ['uv', 'color'] as const;

// renderer_canvas_render_rd.cpp:3187-3212
/** @canonical A mesh's geometry in canvas paint order, before instancing and vertex conversion */
export function canvasGeometries(parts: readonly SurfacedPart[]): THREE.BufferGeometry[] {
  if (parts.length <= 1) return parts.map((part) => part.geometry);
  const ordered: { index: number; geometry: THREE.BufferGeometry }[] = [];
  for (const { geometry, surfaceIndices } of parts) {
    const first = surfaceIndices[0]!;
    if (surfaceIndices.at(-1) === first + surfaceIndices.length - 1) {
      ordered.push({ index: first, geometry });
      continue;
    }
    // A part can straddle a different primitive or a surface with different skinning.
    surfaceIndices.forEach((index, group) => {
      ordered.push({ index, geometry: canvasSurface(geometry, group) });
    });
  }
  ordered.sort((a, b) => a.index - b.index);
  return ordered.map((entry) => entry.geometry);
}

// ArrayMesh parts pack each surface's vertices together. Share those bytes and rebase just its indices.
function canvasSurface(source: THREE.BufferGeometry, group: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const starts = surfaceStartsOf(source);
  const first = starts[group]!;
  const end = starts[group + 1] ?? source.getAttribute('position').count;
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { array, itemSize, normalized } = attribute;
    const data = array.subarray(first * itemSize, end * itemSize);
    geometry.setAttribute(name, new THREE.BufferAttribute(data, itemSize, normalized));
  }
  const { start, count } = source.groups[group]!;
  const indices = source.getIndex()!.array.slice(start, start + count);
  for (let i = 0; i < count; i++) indices[i] = indices[i]! - first;
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  copyDrawnPrimitive(source, geometry);
  return geometry;
}

/**
 * The canvas position of each vertex of `source`: (x, -y, 0), since Godot's canvas runs +y down and
 * the world runs +y up.
 */
export function canvasPositions(
  source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
): Float32Array {
  const positions = new Float32Array(source.count * 3);
  for (let i = 0; i < source.count; i++) {
    positions[i * 3] = source.getX(i);
    positions[i * 3 + 1] = -source.getY(i);
  }
  return positions;
}

/**
 * `geometry` with the position at (x, -y, 0), as {@link canvasPositions}. The points or lines mark
 * carries over. The UV, colour and index buffers are the source's own, shared. The caller disposes
 * the result, which owns only its positions.
 *
 * @canonical A mesh's geometry as the 2D canvas draws it
 */
export function canvasMeshGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const canvas = new THREE.BufferGeometry();
  canvas.setAttribute(
    'position',
    new THREE.BufferAttribute(canvasPositions(geometry.getAttribute('position')), 3)
  );
  for (const name of CANVAS_ATTRIBUTES) {
    const attribute = geometry.getAttribute(name);
    if (attribute) canvas.setAttribute(name, attribute);
  }
  const index = geometry.getIndex();
  if (index) {
    canvas.setIndex(index);
    // The canvas draws no mesh LOD, and the shared index holds them after the full surfaces.
    canvas.setDrawRange(0, fullIndexCount(geometry));
  }
  copyDrawnPrimitive(geometry, canvas);
  return canvas;
}
