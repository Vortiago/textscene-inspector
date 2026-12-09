/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  SSAO_ROTATION_MATRICES,
  type BufferSize,
} from '../../godot/rendering/environment/screenSpaceAmbientOcclusion.js';
import type { StoredImage } from '../template/compute/tiledDispatch.js';

/** `SSEffectsGatherConstants`, four `vec4` per pass, which SSAO and SSIL share (`ss_effects.cpp:75-104`). */
export const GATHER_ROTATION_MATRICES = Array.from(
  { length: SSAO_ROTATION_MATRICES.length / 4 },
  (_, index) => new THREE.Vector4().fromArray(SSAO_ROTATION_MATRICES, index * 4)
);

/** Each push constant of `parameters` under its uniform's name: a pair as a vector. */
export function paramsValues(parameters: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(parameters).map(([name, value]) => [
      `params.${name}`,
      Array.isArray(value) ? new THREE.Vector2(...(value as [number, number])) : value,
    ])
  );
}

/** The push constants that place slice `slice`'s gather in a frame of `frame` (`ss_effects.cpp:1073-1077`). */
export function sliceValues(slice: number, frame: BufferSize): Record<string, unknown> {
  const offset = [slice % 2, Math.trunc(slice / 2)] as const;
  return {
    'params.pass': slice,
    'params.pass_coord_offset': new THREE.Vector2(...offset),
    'params.pass_uv_offset': new THREE.Vector2(offset[0] / frame.width, offset[1] / frame.height),
  };
}

/** Layer `slice` of an array of slices, as a pass stores it. */
export function arrayLayer(array: THREE.WebGLArrayRenderTarget, slice: number): StoredImage {
  return { target: array, size: [array.width, array.height], layer: slice };
}
