import type * as THREE from 'three';
import { byteOf } from '../../godot/project/image.js';
import { NO_GI, type InstanceGi } from './lightmaps.js';
import {
  INSTANCE_FLAGS_NON_UNIFORM_SCALE,
  INSTANCE_FLAGS_PARTICLE_TRAIL_SHIFT,
  INSTANCE_FLAGS_PARTICLES,
} from '../../godot/rendering/forwardClustered.js';

/** `INSTANCE_FLAGS_FADE_SHIFT`: the fade alpha's byte, 255 for an instance that does not fade. */
const FADE_SHIFT = 24;

/** What one draw's instance words hold. */
export interface DrawnInstance {
  readonly world: THREE.Matrix4;
  readonly layers: number;
  /** The location of the instance's uniforms in the global buffer, -1 for none. */
  readonly instanceUniforms?: number;
  readonly gi?: InstanceGi;
  /** The instance's fade, `fade_alpha` (`render_forward_clustered.cpp:979`), 1 for none. */
  readonly fade?: number;
  /** A particle emitter's sections for each particle, 1 with no trail; none for any other instance. */
  readonly particleTrailSteps?: number;
}

const UNIT_AABB_SIZE = [1, 1, 1, 0];

/** `InstanceData` in std430 bytes (`scene_forward_clustered_inc.glsl:338-353`). */
const INSTANCE_BYTES = 176;

/** WebGL 2's least `MAX_UNIFORM_BLOCK_SIZE`, so one draw's instances fit a block on every device. */
const LEAST_UNIFORM_BLOCK_BYTES = 16384;

/** The instances one draw reads: Godot repeats up to `MAX_REPEATS`, where a uniform block holds this many. */
export const INSTANCES_PER_DRAW = Math.floor(LEAST_UNIFORM_BLOCK_BYTES / INSTANCE_BYTES);

/** Words and the floats over the same bytes, as a uniform block's `BlockWords` holds them. */
export interface InstanceWords {
  readonly words: Uint32Array;
  readonly floats: Float32Array;
}

/**
 * Writes an uncompressed surface's instance into `target` (`render_forward_clustered.cpp:820-850`).
 * @perFrame
 */
export function writeInstanceWords(
  { words, floats }: InstanceWords,
  { world, layers, instanceUniforms = -1, gi = NO_GI, fade = 1, particleTrailSteps }: DrawnInstance
): void {
  writeTransposed3x4(floats, 0, world);
  // The surface's AABB of an uncompressed surface: position 0, size 1, and a uv scale of 0.
  floats.fill(0, 12, 16).set(UNIT_AABB_SIZE, 16);
  floats.fill(0, 20, 24);
  words[24] = (instanceFlags(world, fade) | particleFlags(particleTrailSteps) | gi.flags) >>> 0;
  words[25] = instanceUniforms >>> 0;
  words[26] = gi.offset;
  words[27] = layers;
  writeTransposed3x4(floats, 28, world);
  floats.set(gi.lightmapUvScale, 40);
}

/**
 * `store_transform_transposed_3x4` (`material_storage.h`): the first three rows, one after another.
 * @perFrame
 */
function writeTransposed3x4(floats: Float32Array, offset: number, matrix: THREE.Matrix4): void {
  const e = matrix.elements;
  for (let row = 0; row < 3; row++) {
    const at = offset + row * 4;
    floats[at] = e[row]!;
    floats[at + 1] = e[4 + row]!;
    floats[at + 2] = e[8 + row]!;
    floats[at + 3] = e[12 + row]!;
  }
}

/**
 * The fade byte, and the non-uniform scale bit.
 * @perFrame
 */
function instanceFlags(world: THREE.Matrix4, fade: number): number {
  const scale = isNonUniformScale(world) ? INSTANCE_FLAGS_NON_UNIFORM_SCALE : 0;
  return ((byteOf(Math.fround(fade)) << FADE_SHIFT) | scale) >>> 0;
}

/**
 * A particle draw's bits (`render_forward_clustered.cpp:4350-4358`).
 * @perFrame
 */
function particleFlags(trailSteps: number | undefined): number {
  if (trailSteps === undefined) return 0;
  return (INSTANCE_FLAGS_PARTICLES | (trailSteps << INSTANCE_FLAGS_PARTICLE_TRAIL_SHIFT)) >>> 0;
}

/** @perFrame */
function axisLength(elements: readonly number[], column: number): number {
  return Math.fround(Math.hypot(elements[column]!, elements[column + 1]!, elements[column + 2]!));
}

/**
 * Whether a scale axis is under 0.9 of the largest (`renderer_geometry_instance.cpp:72-78`).
 * @perFrame
 */
export function isNonUniformScale(world: THREE.Matrix4): boolean {
  const e = world.elements;
  const x = axisLength(e, 0);
  const y = axisLength(e, 4);
  const z = axisLength(e, 8);
  const most = Math.max(x, y, z);
  const least = Math.min(x, y, z);
  return most >= 0 && Math.fround(least / most) < 0.9;
}
