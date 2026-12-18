/**
 * A mesh drawn once for each instance of a MultiMesh, as one geometry. Godot's canvas draws each
 * surface with one instanced call (`renderer_canvas_render_rd.cpp:3187-3212`): every instance of
 * surface 0, then every instance of surface 1. One merged index order blends the same way here.
 */

import * as THREE from 'three';
import { copyDrawnPrimitive } from '../../resources/meshes/godotSurface';
import { fullIndexCount } from '../../resources/meshes/surfaceLods';
import type { MultiMeshInstance } from '../../resources/meshes/multimesh';
import { cellU, cellV, cellX, cellY, flipbookCell, type ParticlesFlipbook } from '../particlesFlipbook';
import { PARTICLE_COLOR_OFFSET, PARTICLE_CUSTOM_OFFSET } from '../../nodes/shared/particles3d/particleBuffer';
import { PARTICLE_INSTANCE_FLOATS } from '../../godot/scene/cpuParticles.js';
import { canvasPositions } from './canvasMeshGeometry';
import { CANVAS_ITEM_MATERIAL_FLIPBOOK_CUSTOM_Z } from '../../godot/scene/canvasItemMaterial';

/** The one instance of a mesh a MeshInstance2D draws: untransformed, uncoloured, with no custom data. */
export const MESH_INSTANCE: MultiMeshInstance = {
  transform: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0]),
  color: null,
  customData: null,
};

/** The vertex colour channel as stored, which an sRGB canvas multiplies. */
const keepChannel = (channel: number) => channel;

/**
 * `geometry` copied once per instance, in canvas space (see {@link canvasPositions}): shrunk to a
 * flipbook cell, then under the instance transform (`canvas.glsl:253-266`). The colour is the vertex
 * colour, through `decodeVertexColor`, times the instance colour as stored: a linear canvas decodes
 * the attribute alone (`canvas.glsl:176-178,255`). The caller disposes the result.
 */
export function canvasInstancesGeometry(
  geometry: THREE.BufferGeometry,
  instances: readonly MultiMeshInstance[],
  flipbook: ParticlesFlipbook | null,
  decodeVertexColor: (channel: number) => number = keepChannel
): THREE.BufferGeometry {
  const hasColors =
    geometry.getAttribute('color') !== undefined || instances.some((instance) => instance.color);
  const merged = new MergedCanvasInstances(
    geometry,
    instances.length,
    hasColors,
    flipbook,
    decodeVertexColor
  );
  merged.write(instanceRows(instances));
  return merged.geometry;
}

/** Each instance as a particle row: its 2D transform, its colour (white for none) and its custom data. */
function instanceRows(instances: readonly MultiMeshInstance[]): Float32Array {
  const rows = new Float32Array(instances.length * PARTICLE_INSTANCE_FLOATS);
  instances.forEach(({ transform, color, customData }, index) => {
    const at = index * PARTICLE_INSTANCE_FLOATS;
    rows.set(transform, at);
    rows.set(color ?? WHITE_LANES, at + PARTICLE_COLOR_OFFSET);
    if (customData) rows.set(customData, at + PARTICLE_CUSTOM_OFFSET);
  });
  return rows;
}

const WHITE_LANES = [1, 1, 1, 1];

/** The merged geometry of `count` copies of a mesh, placed in place by each write from particle rows. */
export class MergedCanvasInstances {
  readonly geometry = new THREE.BufferGeometry();
  /** The geometry's box, which each write measures again. */
  private readonly box = (this.geometry.boundingBox = new THREE.Box3());
  private readonly canvasPosition: Float32Array;
  private readonly uv: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  private readonly vertexColor: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined;
  private readonly vertexCount: number;
  private readonly positions: THREE.BufferAttribute;
  private readonly uvs: THREE.BufferAttribute | null;
  private readonly colors: THREE.BufferAttribute | null;

  constructor(
    source: THREE.BufferGeometry,
    private readonly count: number,
    hasColors: boolean,
    private readonly flipbook: ParticlesFlipbook | null,
    private readonly decodeVertexColor: (channel: number) => number = keepChannel
  ) {
    this.canvasPosition = canvasPositions(source.getAttribute('position'));
    this.uv = source.getAttribute('uv');
    this.vertexColor = source.getAttribute('color');
    this.vertexCount = this.canvasPosition.length / 3;
    const vertices = count * this.vertexCount;
    this.positions = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
    this.uvs = this.uv ? new THREE.BufferAttribute(new Float32Array(vertices * 2), 2) : null;
    // itemSize 4 makes three define USE_COLOR_ALPHA, which carries the per-instance alpha.
    this.colors = hasColors ? new THREE.BufferAttribute(new Float32Array(vertices * 4), 4) : null;
    this.geometry.setAttribute('position', this.positions);
    if (this.uvs) this.geometry.setAttribute('uv', this.uvs);
    if (this.colors) this.geometry.setAttribute('color', this.colors);
    setInstancesIndex(this.geometry, source, count, this.vertexCount);
    copyDrawnPrimitive(source, this.geometry);
  }

  /**
   * Places every copy from its row of `rows`.
   * @perFrame
   */
  write(rows: Float32Array): void {
    for (let index = 0; index < this.count; index++)
      this.writeCopy(index, rows, index * PARTICLE_INSTANCE_FLOATS);
    this.positions.needsUpdate = true;
    if (this.uvs) this.uvs.needsUpdate = true;
    if (this.colors) this.colors.needsUpdate = true;
    this.writeBox();
  }

  /**
   * The box of the drawn copies, without a hidden particle at infinity (particles_copy.glsl:213).
   * @perFrame
   */
  private writeBox(): void {
    const box = this.box.makeEmpty();
    const positions = this.positions.array as Float32Array;
    for (let at = 0; at < positions.length; at += 3) {
      const x = positions[at]!;
      const y = positions[at + 1]!;
      if (Number.isFinite(x) && Number.isFinite(y))
        box.expandByPoint(boxCorner.set(x, y, positions[at + 2]!));
    }
  }

  /** @perFrame */
  private writeCopy(index: number, rows: Float32Array, at: number): void {
    const cell = flipbookCell(
      this.flipbook,
      rows[at + PARTICLE_CUSTOM_OFFSET + CANVAS_ITEM_MATERIAL_FLIPBOOK_CUSTOM_Z]!
    );
    const { canvasPosition, uv, vertexCount } = this;
    const positions = this.positions.array as Float32Array;
    const uvs = this.uvs?.array as Float32Array | undefined;
    for (let v = 0; v < vertexCount; v++) {
      const vertex = index * vertexCount + v;
      // Godot's y runs down, and the canvas geometry has already turned it up for the world.
      const x = cellX(cell, canvasPosition[v * 3]!);
      const y = cellY(cell, -canvasPosition[v * 3 + 1]!);
      positions[vertex * 3] = rows[at]! * x + rows[at + 1]! * y + rows[at + 3]!;
      positions[vertex * 3 + 1] = -(rows[at + 4]! * x + rows[at + 5]! * y + rows[at + 7]!);
      if (uv && uvs) {
        uvs[vertex * 2] = cellU(cell, uv.getX(v));
        uvs[vertex * 2 + 1] = cellV(cell, uv.getY(v));
      }
      if (this.colors) this.writeColor(vertex, v, rows, at + PARTICLE_COLOR_OFFSET);
    }
  }

  /** @perFrame */
  private writeColor(vertex: number, v: number, rows: Float32Array, colorAt: number): void {
    const { vertexColor, decodeVertexColor } = this;
    const colors = this.colors!.array as Float32Array;
    colors[vertex * 4] = decodeVertexColor(vertexColor?.getX(v) ?? 1) * rows[colorAt]!;
    colors[vertex * 4 + 1] = decodeVertexColor(vertexColor?.getY(v) ?? 1) * rows[colorAt + 1]!;
    colors[vertex * 4 + 2] = decodeVertexColor(vertexColor?.getZ(v) ?? 1) * rows[colorAt + 2]!;
    colors[vertex * 4 + 3] =
      (vertexColor && vertexColor.itemSize === 4 ? vertexColor.getW(v) : 1) * rows[colorAt + 3]!;
  }
}

/** Scratch of one vertex of `writeBox`, overwritten by the next. */
const boxCorner = new THREE.Vector3();

/** The index of `count` copies, surface by surface; none for a whole unindexed surface. */
function setInstancesIndex(
  merged: THREE.BufferGeometry,
  source: THREE.BufferGeometry,
  count: number,
  vertexCount: number
): void {
  const index = source.getIndex();
  const ranges = surfaceRanges(source, index ? fullIndexCount(source) : vertexCount);
  // A single unindexed surface over every vertex needs no index: its vertices already run in instance order.
  const isWholeUnindexedSurface =
    !index && ranges.length === 1 && ranges[0]!.start === 0 && ranges[0]!.count === vertexCount;
  if (!isWholeUnindexedSurface)
    merged.setIndex(new THREE.BufferAttribute(surfaceMajorIndex(index, ranges, count, vertexCount), 1));
}

interface Range {
  start: number;
  count: number;
}

/** The index or vertex ranges of each surface of `geometry`, or the whole of it when it has no groups. */
function surfaceRanges(geometry: THREE.BufferGeometry, length: number): readonly Range[] {
  return geometry.groups.length > 0 ? geometry.groups : [{ start: 0, count: length }];
}

/**
 * The index of `copies` copies of a mesh of `vertexCount` vertices, each surface's range for every
 * copy before the next surface's. `index` is null for an unindexed mesh, whose ranges are vertices.
 */
function surfaceMajorIndex(
  index: THREE.BufferAttribute | null,
  ranges: readonly Range[],
  copies: number,
  vertexCount: number
): Uint32Array {
  const perCopy = ranges.reduce((total, range) => total + range.count, 0);
  const merged = new Uint32Array(copies * perCopy);
  let at = 0;
  for (const { start, count } of ranges) {
    // Read the source range once, not once per copy.
    const source = new Uint32Array(count);
    for (let i = 0; i < count; i++) source[i] = index ? index.getX(start + i) : start + i;
    for (let copy = 0; copy < copies; copy++) {
      const offset = copy * vertexCount;
      for (let i = 0; i < count; i++) merged[at++] = source[i]! + offset;
    }
  }
  return merged;
}
