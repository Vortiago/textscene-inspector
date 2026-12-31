import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import type { DepthVertex } from '../material/baseMaterialShader.js';
import type { DrawnObject } from '../pipeline/opaqueSurfaces.js';
import { MAX_COPY_REGIONS } from '../template/compute/texelQuads.js';
import { VERTEX_ANGLE_ATTRIBUTE } from './meshAttributes.js';

// Cap the CPU work at 8192 vertices, even for geometry with no usable bounds.
const MAX_SURFACES = 128;
const MAX_VERTICES = 64;
// A command to copy a small gap can cost more than copying the gap with its neighbours.
const MERGE_GAP_PIXELS = 1024;
const MAX_COPY_FRACTION = 0.75;
// Allow for the float32 products and sums in the model, view and projection, including a billboard scale.
const RELATIVE_ERROR = 32 * 2 ** -23;
// The square of a smaller length can fall below the smallest normal float32.
const MIN_SCALE = 2 ** -63;
// Include edge samples and the neighbouring invocations of each fragment quad.
const PADDING = 2;

/** @perFrame */
function area({ min, max }: THREE.Box2): number {
  return (max.x - min.x) * (max.y - min.y);
}

// Use sums of magnitudes so that opposite translations cannot hide large rounding errors.
/** @perFrame */
function magnitudes(v: THREE.Vector4, matrix: THREE.Matrix4): void {
  const { x, y, z, w } = v;
  const m = matrix.elements;
  for (let i = 0; i < 4; i++) {
    v.setComponent(
      i,
      Math.abs(m[i]!) * x + Math.abs(m[i + 4]!) * y + Math.abs(m[i + 8]!) * z + Math.abs(m[i + 12]!) * w
    );
  }
}

/** @perFrame */
function positionsOf(object: DrawnObject): THREE.BufferAttribute | null {
  if (
    !(object instanceof THREE.Mesh) ||
    object instanceof THREE.InstancedMesh ||
    object instanceof THREE.SkinnedMesh ||
    object instanceof THREE.BatchedMesh
  )
    return null;
  const geometry = object.geometry;
  const positions = geometry.getAttribute('position');
  if (
    !(positions instanceof THREE.BufferAttribute) ||
    !(positions.array instanceof Float32Array) ||
    positions.itemSize !== 3 ||
    positions.normalized ||
    positions instanceof THREE.InstancedBufferAttribute ||
    positions.count > MAX_VERTICES ||
    geometry.getAttribute(VERTEX_ANGLE_ATTRIBUTE) !== positions ||
    geometry instanceof THREE.InstancedBufferGeometry
  )
    return null;
  return positions;
}

/** @perFrame */
function hasFullViewport(target: THREE.WebGLRenderTarget): boolean {
  const { x, y, z, w } = target.viewport;
  return (
    x === 0 &&
    y === 0 &&
    z === target.width &&
    w === target.height &&
    !target.scissorTest &&
    target.depth === 1 &&
    !(target instanceof THREE.WebGLCubeRenderTarget)
  );
}

export class DepthRegions {
  private readonly pool = Array.from({ length: MAX_COPY_REGIONS }, () => new THREE.Box2());
  private readonly boxes: THREE.Box2[] = [];
  private readonly model = new THREE.Matrix4();
  private readonly clip = new THREE.Matrix4();
  private readonly scale = new THREE.Vector3();
  private readonly vertex = new THREE.Vector4();
  private readonly error = new THREE.Vector4();
  private readonly box = new THREE.Box2();
  private readonly union = new THREE.Box2();
  private count = 0;
  private pixels = 0;
  private needsFullFrame = false;

  // An empty list proves that all readers miss the frame. Null gives no such guarantee.
  get regions(): readonly THREE.Box2[] | null {
    return this.needsFullFrame || this.count === 0 ? null : this.boxes;
  }

  /** @perFrame */
  reset(): void {
    this.needsFullFrame = false;
    this.count = 0;
    this.pixels = 0;
    truncate(this.boxes, 0);
  }

  /** @perFrame */
  add(
    object: DrawnObject,
    vertex: DepthVertex | undefined,
    camera: THREE.Camera,
    target?: THREE.WebGLRenderTarget | null
  ): void {
    if (this.needsFullFrame) return;
    if (
      !target ||
      !vertex ||
      camera instanceof THREE.ArrayCamera ||
      ++this.count > MAX_SURFACES ||
      !hasFullViewport(target)
    ) {
      this.needsFullFrame = true;
      return;
    }
    const positions = positionsOf(object);
    if (!positions || !this.setModel(object, vertex, camera) || !this.project(positions, camera, target)) {
      this.needsFullFrame = true;
      return;
    }
    this.include();
    if (this.pixels >= target.width * target.height * MAX_COPY_FRACTION) this.needsFullFrame = true;
  }

  /** @perFrame */
  private setModel(object: DrawnObject, vertex: DepthVertex, camera: THREE.Camera): boolean {
    if (vertex === 'mesh') {
      this.model.copy(object.matrixWorld);
      return true;
    }
    // material.cpp:1263-1283
    this.model.copy(camera.matrixWorld).copyPosition(object.matrixWorld);
    if (vertex === 'scaled-billboard') {
      const scale = this.scale.setFromMatrixScale(object.matrixWorld);
      if (Math.min(scale.x, scale.y, scale.z) < MIN_SCALE || !Number.isFinite(Math.fround(scale.lengthSq())))
        return false;
      this.model.scale(scale);
    }
    return true;
  }

  /** @perFrame */
  private prepareProjection(positions: THREE.BufferAttribute, camera: THREE.Camera): void {
    const { model, clip, error } = this;
    const { matrixWorldInverse: view, projectionMatrix: projection } = camera;
    clip.multiplyMatrices(view, model).premultiply(projection);
    error.set(0, 0, 0, 1);
    for (let i = 0; i < positions.count; i++) {
      error.x = Math.max(error.x, Math.abs(positions.getX(i)));
      error.y = Math.max(error.y, Math.abs(positions.getY(i)));
      error.z = Math.max(error.z, Math.abs(positions.getZ(i)));
    }
    magnitudes(error, model);
    magnitudes(error, view);
    magnitudes(error, projection);
    error.multiplyScalar(RELATIVE_ERROR);
  }

  /** @perFrame */
  private project(
    positions: THREE.BufferAttribute,
    camera: THREE.Camera,
    { width, height }: THREE.WebGLRenderTarget
  ): boolean {
    const { clip, box, vertex, error } = this;
    this.prepareProjection(positions, camera);
    const { min, max } = box.makeEmpty();
    for (let i = 0; i < positions.count; i++) {
      vertex.set(positions.getX(i), positions.getY(i), positions.getZ(i), 1).applyMatrix4(clip);
      const w = vertex.w - error.w;
      if (!(w > 0)) return false;
      const x = vertex.x / vertex.w;
      const y = vertex.y / vertex.w;
      const dx = (error.x + Math.abs(x) * error.w) / w;
      const dy = (error.y + Math.abs(y) * error.w) / w;
      min.x = Math.min(min.x, x - dx);
      min.y = Math.min(min.y, y - dy);
      max.x = Math.max(max.x, x + dx);
      max.y = Math.max(max.y, y + dy);
    }
    if (!Number.isFinite(min.x + min.y + max.x + max.y)) return false;
    min.x = Math.max(0, Math.floor(((min.x + 1) * width) / 2) - PADDING);
    min.y = Math.max(0, Math.floor(((min.y + 1) * height) / 2) - PADDING);
    max.x = Math.min(width, Math.ceil(((max.x + 1) * width) / 2) + PADDING);
    max.y = Math.min(height, Math.ceil(((max.y + 1) * height) / 2) + PADDING);
    return true;
  }

  /** @perFrame */
  private include(): void {
    const { box, boxes, pool, union } = this;
    if (box.min.x >= box.max.x || box.min.y >= box.max.y) return;
    // Prefer one copy over two for nearby rectangles. At the limit grow the cheapest rectangle.
    let extra = boxes.length < MAX_COPY_REGIONS ? area(box) + MERGE_GAP_PIXELS : Infinity;
    let closest: THREE.Box2 | undefined;
    for (let i = 0; i < boxes.length; i++) {
      const other = boxes[i]!;
      const added = area(union.copy(other).union(box)) - area(other);
      if (added < extra) {
        extra = added;
        closest = other;
      }
    }
    if (closest) {
      closest.union(box);
      this.pixels += extra;
      return;
    }
    const next = pool[boxes.length]!;
    boxes.push(next.copy(box));
    this.pixels += area(box);
  }
}
