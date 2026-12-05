import type * as THREE from 'three';
import { NO_GI, type InstanceGi } from './lightmaps.js';

/** `InstanceData` (`render_forward_clustered.h:328-338`), in the std430 layout the template reads. */
const INSTANCE_WORDS = 44;

/** `INSTANCE_FLAGS_NON_UNIFORM_SCALE` (`scene_forward_clustered_inc.glsl:175`). */
export const NON_UNIFORM_SCALE = 1 << 4;

/** `INSTANCE_FLAGS_FADE_SHIFT`: the fade alpha's byte, 255 for an object that does not fade. */
const FADE_SHIFT = 24;

/** What one draw's instance words hold. */
export interface DrawnInstance {
  readonly world: THREE.Matrix4;
  readonly layers: number;
  /** The location of the instance's uniforms in the global buffer, -1 for none. */
  readonly instanceUniforms?: number;
  readonly gi?: InstanceGi;
}

/** An uncompressed, unfaded surface (`render_forward_clustered.cpp:820-850`). */
export function instanceWords({
  world,
  layers,
  instanceUniforms = -1,
  gi = NO_GI,
}: DrawnInstance): Uint32Array {
  const words = new Uint32Array(INSTANCE_WORDS);
  const floats = new Float32Array(words.buffer);
  const transform = transposed3x4(world);
  floats.set(transform, 0);
  // The surface's AABB of an uncompressed surface: position 0, size 1, and a uv scale of 0.
  floats.set([1, 1, 1, 0], 16);
  words[24] = (instanceFlags(world) | gi.flags) >>> 0;
  words[25] = instanceUniforms >>> 0;
  words[26] = gi.offset;
  words[27] = layers;
  floats.set(transform, 28);
  floats.set(gi.lightmapUvScale, 40);
  return words;
}

/** `store_transform_transposed_3x4` (`material_storage.h`): the first three rows, one after another. */
export function transposed3x4(matrix: THREE.Matrix4): number[] {
  const e = matrix.elements;
  return [0, 1, 2].flatMap((row) => [e[row]!, e[4 + row]!, e[8 + row]!, e[12 + row]!]);
}

/** The fade byte, and the non-uniform scale bit. */
function instanceFlags(world: THREE.Matrix4): number {
  return ((255 << FADE_SHIFT) | (isNonUniformScale(world) ? NON_UNIFORM_SCALE : 0)) >>> 0;
}

/** Whether a scale axis is under 0.9 of the largest (`renderer_geometry_instance.cpp:72-78`). */
export function isNonUniformScale(world: THREE.Matrix4): boolean {
  const e = world.elements;
  const axis = (column: number) => Math.fround(Math.hypot(e[column]!, e[column + 1]!, e[column + 2]!));
  const x = axis(0);
  const y = axis(4);
  const z = axis(8);
  const most = Math.max(x, y, z);
  const least = Math.min(x, y, z);
  return most >= 0 && Math.fround(least / most) < 0.9;
}
