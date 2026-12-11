import * as THREE from 'three';
import {
  CANVAS_INSTANCING_SINGLE,
  BATCH_FLAGS_INSTANCING_MASK,
  BATCH_FLAGS_INSTANCING_HAS_COLORS,
  BATCH_FLAGS_INSTANCING_HAS_CUSTOM_DATA,
} from '../../godot/rendering/canvasRenderer.js';
import { MULTIMESH_TRANSFORM_2D_FLOATS } from '../../godot/rendering/meshStorage.js';

/** One instance of a 2D MultiMesh: its transform rows, and its colour and custom data or null for none. */
export interface CanvasInstance {
  readonly transform: Float32Array;
  readonly color: Float32Array | null;
  readonly customData: Float32Array | null;
}

/** A 2D MultiMesh's instance buffer as the canvas template reads it from `transforms.data`. */
export interface CanvasInstances {
  readonly count: number;
  /** Each instance's two transform rows, then its colour and custom data where used. */
  readonly words: Uint32Array;
  readonly usesColors: boolean;
  readonly usesCustomData: boolean;
  /** The rows each instance spans: a particle's trail sections, or 1. */
  readonly trailSize?: number;
}

/** Every bit of `batch_flags` the instancing of a batch sets. */
export const INSTANCING_BITS =
  BATCH_FLAGS_INSTANCING_MASK | BATCH_FLAGS_INSTANCING_HAS_COLORS | BATCH_FLAGS_INSTANCING_HAS_CUSTOM_DATA;

export const VECTOR_FLOATS = 4;

/** The buffer `multimesh_set_buffer` holds for `instances`, every instance in one format. */
export function canvasInstances(instances: readonly CanvasInstance[]): CanvasInstances {
  const usesColors = instances[0]?.color != null;
  const usesCustomData = instances[0]?.customData != null;
  const stride =
    MULTIMESH_TRANSFORM_2D_FLOATS + (usesColors ? VECTOR_FLOATS : 0) + (usesCustomData ? VECTOR_FLOATS : 0);
  const floats = new Float32Array(instances.length * stride);
  instances.forEach(({ transform, color, customData }, index) => {
    let offset = index * stride;
    if (transform.length !== MULTIMESH_TRANSFORM_2D_FLOATS)
      throw new Error(
        `expected ${MULTIMESH_TRANSFORM_2D_FLOATS} transform floats a 2D instance, got ${transform.length}`
      );
    floats.set(transform, offset);
    offset += MULTIMESH_TRANSFORM_2D_FLOATS;
    if (usesColors) {
      floats.set(color!, offset);
      offset += VECTOR_FLOATS;
    }
    if (usesCustomData) floats.set(customData!, offset);
  });
  return { count: instances.length, words: new Uint32Array(floats.buffer), usesColors, usesCustomData };
}

/** `trailSize` rows a particle, as the copy writes them (`particles_copy.glsl:216-222`). */
export function particleInstances(rows: readonly CanvasInstance[], trailSize: number): CanvasInstances {
  return { ...canvasInstances(rows), count: rows.length / trailSize, trailSize };
}

/**
 * The instancing bits of a multimesh or particles batch (`renderer_canvas_render_rd.cpp:2792-2818`).
 * @perFrame
 */
export function instancingFlags({
  usesColors,
  usesCustomData,
  trailSize = CANVAS_INSTANCING_SINGLE,
}: CanvasInstances): number {
  return (
    (trailSize & BATCH_FLAGS_INSTANCING_MASK) |
    (usesColors ? BATCH_FLAGS_INSTANCING_HAS_COLORS : 0) |
    (usesCustomData ? BATCH_FLAGS_INSTANCING_HAS_CUSTOM_DATA : 0)
  );
}

/**
 * `geometry` drawn `count` times in one call, sharing its attributes and index.
 * @notPerFrame a mesh batch builds its instanced geometry once, when its layout changes
 */
export function instancedGeometry(
  geometry: THREE.BufferGeometry,
  count: number
): THREE.InstancedBufferGeometry {
  const instanced = new THREE.InstancedBufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes))
    instanced.setAttribute(name, attribute);
  instanced.setIndex(geometry.getIndex());
  instanced.instanceCount = count;
  instanced.boundingSphere = geometry.boundingSphere;
  return instanced;
}
