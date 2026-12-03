/**
 * The pose a GPUParticles3D freezes at: the particles after the seconds the first frame spends
 * (`particles_storage.cpp:1542-1563`), as the shared particle buffer in node space.
 *
 * Derived from Godot Engine (`servers/rendering/renderer_rd/storage_rd/particles_storage.cpp` and `servers/rendering/renderer_rd/shaders/particles_copy.glsl`), used
 * under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 *   Permission is hereby granted, free of charge, to any person obtaining
 *   a copy of this software and associated documentation files (the
 *   "Software"), to deal in the Software without restriction, including
 *   without limitation the rights to use, copy, modify, merge, publish,
 *   distribute, sublicense, and/or sell copies of the Software, and to
 *   permit persons to whom the Software is furnished to do so, subject to
 *   the following conditions:
 *
 *   The above copyright notice and this permission notice shall be
 *   included in all copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
 *   EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 *   MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 *   IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 *   CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 *   TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 *   SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import { storedReal as f } from '../../../godot/math/real.js';
import { settleFrameTime, settleSeconds } from '../cpuparticles/process';
import type { GpuEmitter } from './emitter';

/** What a trail asks of the settle. */
export interface TrailRequest {
  /** The bind pose count, `S` (`particles_storage.cpp:645-647`): every particle draws `S` sections. */
  sections: number;
  /** `trail_lifetime`, in seconds. */
  lifetime: number;
}

/** How the rows of a settled trail are laid out. */
export interface TrailLayout {
  /** The sections of each particle: its rows are contiguous, section 0 first. */
  sections: number;
  /** The steps of history, `H`. */
  depth: number;
  /** `1 / fixed_fps` as the copy shader reads it, a float. */
  frameDelta: number;
}

export interface SettledGpuParticles {
  /**
   * The live particles in index order, each {@link PARTICLE_FLOATS} floats, in node space. With a
   * trail, each particle holds one row for each section.
   */
  buffer: Float32Array;
  /** Each row's velocity, three floats, in the space the particles simulate in (`particles.glsl` `velocity`). */
  velocity: Float32Array;
  /** Null without a trail. */
  trail: TrailLayout | null;
  /** The particle index of each live particle, not of each row. */
  indices: Int32Array;
  /** The system phase after the last step, the double the server holds (`particles_storage.cpp:845`). */
  phase: number;
}

/**
 * The seconds of settle: the authored `preprocess` as the double the node holds, else the seconds
 * that stand for `--particles`, which reach the server as a `real_t`: 1.2 s as a float takes one
 * more step than 1.2 as a double.
 */
export function gpuSettleSeconds(emitter: GpuEmitter): number {
  const seconds = settleSeconds(emitter);
  return emitter.preprocess > 0 ? seconds : f(seconds);
}

/** One settle step of an emitter that steps on the GPU, with or without a trail. */
export function gpuFrameTime(emitter: GpuEmitter, isTrailed: boolean): number {
  return isTrailed ? 1.0 / trailFps(emitter) : settleFrameTime(emitter);
}

// Trails step at 60 fps for `fixed_fps` 0 (`particles_storage.cpp:1471-1478`).
const TRAIL_FPS = 60;
const trailFps = (emitter: GpuEmitter) => (emitter.fixedFps > 0 ? emitter.fixedFps : TRAIL_FPS);

/** The steps of history a trail keeps, `H = max(1, int(trail_lifetime * fps))` (`particles_storage.cpp:1484`). */
export function trailDepth(emitter: GpuEmitter, trail: TrailRequest): number {
  return Math.max(1, Math.trunc(trail.lifetime * trailFps(emitter)));
}
