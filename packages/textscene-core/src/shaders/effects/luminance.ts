/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { LUMINANCE_REDUCE_BLOCK_SIZE } from '../../godot/rendering/environment/toneMapping.js';
import { effectDispatch, type ChainSource } from './effectDispatch.js';

/** `LUMINANCE_REDUCE_READ`, `LUMINANCE_REDUCE` and `LUMINANCE_REDUCE_WRITE` (`luminance.cpp:47-49`). */
const REDUCE_DEFINES = {
  read: '\n#define READ_TEXTURE\n',
  reduce: '\n',
  write: '\n#define WRITE_LUMINANCE\n',
};

const reduceFor = (defines: string, reversed: readonly string[] = []) =>
  effectDispatch('effects/luminance_reduce.glsl', defines, reversed);

/** The last level averages the first rows alone (`luminance.cpp:91`), so the frame reads top row first. */
const REDUCES = {
  read: reduceFor(REDUCE_DEFINES.read, ['source_texture']),
  readTopFirst: reduceFor(REDUCE_DEFINES.read),
  reduce: reduceFor(REDUCE_DEFINES.reduce),
  write: reduceFor(REDUCE_DEFINES.write),
};

function luminanceTarget(width: number, height: number): THREE.WebGLRenderTarget {
  const target = new THREE.WebGLRenderTarget(width, height, {
    type: THREE.FloatType,
    format: THREE.RedFormat,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  });
  target.texture.name = 'PostProcess::luminance';
  return target;
}

/** One view's reduction chain and luminance (`luminance.cpp:62-95`). Written only by `reduceLuminance`. */
export class LuminanceBuffers {
  readonly reduce: THREE.WebGLRenderTarget[] = [];
  /** The luminance the last reduction left, which the tone map and the glow read. */
  current: THREE.WebGLRenderTarget;

  constructor(readonly size: readonly [number, number]) {
    let [width, height] = size;
    do {
      width = Math.max(Math.floor(width / LUMINANCE_REDUCE_BLOCK_SIZE), 1);
      height = Math.max(Math.floor(height / LUMINANCE_REDUCE_BLOCK_SIZE), 1);
      this.reduce.push(luminanceTarget(width, height));
    } while (width > 1 || height > 1);
    // WebGL 2 starts a texture at zero, as `texture_clear` leaves Godot's.
    this.current = luminanceTarget(1, 1);
  }

  dispose(): void {
    for (const target of [...this.reduce, this.current]) target.dispose();
  }
}

/** The adaption of one reduction: `Luminance::luminance_reduction`'s arguments past the buffers. */
export interface LuminanceAdaption {
  readonly minLuminance: number;
  readonly maxLuminance: number;
  /** The step from the last luminance towards this frame's, `adjust_speed * time_step`. */
  readonly adjust: number;
  /** Whether this frame's luminance replaces the last one outright, as after a change of the attributes. */
  readonly isSet: boolean;
}

/** Reduces `source` to `buffers.current`, the average of its brightest channels (`luminance.cpp:202-255`). */
export function reduceLuminance(
  gl: THREE.WebGLRenderer,
  source: ChainSource,
  buffers: LuminanceBuffers,
  { minLuminance, maxLuminance, adjust, isSet }: LuminanceAdaption
): void {
  let [width, height] = buffers.size;
  const last = buffers.reduce.length - 1;
  buffers.reduce.forEach((dest, index) => {
    const mode = index === 0 ? readMode(source) : index === last && !isSet ? 'write' : 'reduce';
    const values = {
      'params.source_size': new THREE.Vector2(width, height),
      'params.max_luminance': maxLuminance,
      'params.min_luminance': minLuminance,
      'params.exposure_adjust': adjust,
      ...(index === 0
        ? { source_texture: source.texture }
        : { source_luminance: buffers.reduce[index - 1]!.texture }),
      ...(mode === 'write' && { prev_luminance: buffers.current.texture }),
    };
    const groups = [
      Math.ceil(width / LUMINANCE_REDUCE_BLOCK_SIZE),
      Math.ceil(height / LUMINANCE_REDUCE_BLOCK_SIZE),
      1,
    ] as const;
    REDUCES[mode](gl).run(gl, groups, values, { target: dest, size: [dest.width, dest.height] });
    width = Math.max(Math.floor(width / LUMINANCE_REDUCE_BLOCK_SIZE), 1);
    height = Math.max(Math.floor(height / LUMINANCE_REDUCE_BLOCK_SIZE), 1);
  });
  [buffers.current, buffers.reduce[last]] = [buffers.reduce[last]!, buffers.current];
}

const readMode = (source: ChainSource) => (source.isTopFirst ? 'readTopFirst' : 'read');
