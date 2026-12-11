import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { rowTextureHolding } from '../template/rowStore.js';
import { shapeTangentsOf } from './shapeTangents.js';

/** `blend_shape_count`, `vertex_count`, `has_normal` and `has_tangent` before the weights (std430). */
const PARAM_WORDS = 4;

/** A texel holds a shape's vertex or normal, and its last lane is never read. */
const TEXEL_FLOATS = 4;

/** Each draw's words as floats and as the words they are, rewritten in place: no garbage a draw. */
const wordsOf = perObject(
  (host: THREE.Mesh) => {
    const floats = new Float32Array(PARAM_WORDS + shapeCountOf(host));
    return { floats, words: new Uint32Array(floats.buffer) };
  },
  { stamp: shapeCountOf }
);

/**
 * The surface's counts, then the weight of each shape, as `blend_shape_weights` holds them.
 * @perFrame
 */
export function blendShapeWeightWords(draw: THREE.Object3D): Uint32Array {
  const host = shapedHostOf(draw);
  const { floats, words } = wordsOf(host);
  const count = floats.length - PARAM_WORDS;
  floats[0] = count;
  floats[1] = host.geometry.getAttribute('position').count;
  floats[2] = host.geometry.hasAttribute('normal') ? 1 : 0;
  floats[3] = host.geometry.hasAttribute('tangent') ? 1 : 0;
  const weights = host.morphTargetInfluences ?? [];
  for (let shape = 0; shape < count; shape++) floats[PARAM_WORDS + shape] = weights[shape] ?? 0;
  return words;
}

/** The shapes of a host with weights, as the animation sets them on it. */
function shapeCountOf(host: THREE.Mesh): number {
  return Math.min(shapesOf(host.geometry)?.length ?? 0, host.morphTargetInfluences?.length ?? 0);
}

/** An emulated point draw is a child of its surface and holds no weights, so it blends at the surface's. */
function shapedHostOf(draw: THREE.Object3D): THREE.Mesh {
  const parent = draw.parent as Partial<THREE.Mesh> | null;
  const isPointDraw = !(draw as THREE.Mesh).morphTargetInfluences && parent?.morphTargetInfluences;
  return (isPointDraw ? parent : draw) as THREE.Mesh;
}

/** A redraw of its parent's surface blends at the parent's weights: three gives it its own, all 0. */
export function blendAtParentWeights(redraw: THREE.Object3D): void {
  Object.defineProperty(redraw, 'morphTargetInfluences', {
    get: () => (redraw.parent as Partial<THREE.Mesh> | null)?.morphTargetInfluences,
    set: () => {},
  });
}

/** Written only by `builtShapes`. Cleared when its geometry is disposed. */
// eslint-disable-next-line no-restricted-syntax -- a disposed or collected geometry drops its entry
const shapeTextures = new WeakMap<THREE.BufferGeometry, THREE.DataTexture>();

/**
 * The texture of the drawn surface's shapes, built at its first draw (`mesh_storage.cpp:440-443`).
 * @perFrame
 */
export function blendShapesOf(draw: THREE.Object3D): THREE.DataTexture | null {
  const { geometry } = shapedHostOf(draw);
  if (!shapesOf(geometry)) return null;
  return shapeTextures.get(geometry) ?? builtShapes(geometry);
}

/** @notPerFrame a surface builds its shapes once, at its first draw */
function builtShapes(geometry: THREE.BufferGeometry): THREE.DataTexture {
  const floats = blendShapeFloats(geometry);
  const texture = rowTextureHolding(new Uint32Array(floats.buffer), undefined);
  shapeTextures.set(geometry, texture);
  geometry.addEventListener('dispose', () => releaseShapes(geometry));
  return texture;
}

function releaseShapes(geometry: THREE.BufferGeometry): void {
  shapeTextures.get(geometry)?.dispose();
  shapeTextures.delete(geometry);
}

/** A surface's shapes: three keeps no position list for shapes that move only normals. */
function shapesOf(geometry: THREE.BufferGeometry): THREE.BufferGeometry['morphAttributes']['position'] {
  return geometry.morphAttributes.position ?? geometry.morphAttributes.normal;
}

/** Each shape's vertices, then its normals and tangents, whole as Godot imports them (`gltf_document.cpp:1813-1899`). */
function blendShapeFloats(geometry: THREE.BufferGeometry): Float32Array {
  const shapeCount = shapesOf(geometry)?.length ?? 0;
  const vertexCount = geometry.getAttribute('position').count;
  const blocks = [
    { base: geometry.getAttribute('position'), shapes: geometry.morphAttributes.position, isAxis: false },
    { base: geometry.getAttribute('normal'), shapes: geometry.morphAttributes.normal, isAxis: true },
    { base: geometry.getAttribute('tangent'), shapes: shapeTangentsOf(geometry), isAxis: true },
  ].filter((block) => block.base);
  const texelsPerShape = vertexCount * blocks.length;
  const floats = new Float32Array(shapeCount * texelsPerShape * TEXEL_FLOATS);
  const value = new THREE.Vector3();
  const offset = new THREE.Vector3();
  for (let index = 0; index < shapeCount; index++) {
    blocks.forEach(({ base, shapes, isAxis }, block) => {
      const shape = shapes?.[index];
      for (let vertex = 0; vertex < vertexCount; vertex++) {
        value.fromBufferAttribute(base, vertex);
        if (shape) wholeShape(value, shape, vertex, offset, geometry);
        if (isAxis) value.normalize();
        value.toArray(floats, (index * texelsPerShape + block * vertexCount + vertex) * TEXEL_FLOATS);
      }
    });
  }
  return floats;
}

/** `base` moved to the shape's value at `vertex`: three holds glTF's offsets, or whole values. */
function wholeShape(
  base: THREE.Vector3,
  shape: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertex: number,
  offset: THREE.Vector3,
  geometry: THREE.BufferGeometry
): void {
  offset.fromBufferAttribute(shape, vertex);
  if (geometry.morphTargetsRelative) base.add(offset);
  else base.copy(offset);
}
