/**
 * The frame loop of `ParticlesStorage::_particles_process` (`particles_storage.cpp:822-849`): the
 * system phase and the cycle count.
 *
 * Derived from Godot Engine (`servers/rendering/renderer_rd/storage_rd/particles_storage.cpp` and `servers/rendering/renderer_rd/shaders/particles.glsl`), used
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
import type { GpuEmitter } from './emitter';

/** The clock of one emitter. `phase` and `cycle` persist between steps. */
export interface SystemClock {
  /** A double, as the server keeps it. */
  phase: number;
  cycle: number;
  emitting: boolean;
  inactiveTime: number;
  /** True until the first step, which numbers the cycles from 0. */
  isClear: boolean;
}

export function startClock(emitter: GpuEmitter): SystemClock {
  return { phase: 0, cycle: 0, emitting: emitter.emitting, inactiveTime: 0, isClear: true };
}

// The tail ages on each requested frame before fixed-step clamping (particles_storage.cpp:1462-1467).
export function isParticleFrameActive(clock: SystemClock, emitter: GpuEmitter, delta: number): boolean {
  clock.inactiveTime = clock.emitting ? 0 : clock.inactiveTime + delta * emitter.speedScale;
  return clock.inactiveTime <= emitter.lifetime * 1.2;
}

/** What one step gives the shader of every particle (`FRAME`). */
export interface FrameParams {
  emitting: boolean;
  /** Floats, as the shader reads them. */
  systemPhase: number;
  previousPhase: number;
  delta: number;
  cycle: number;
}

/** Advances `clock` by `delta` seconds, as a `double`, and returns the frame its particles read. */
export function advanceClock(clock: SystemClock, emitter: GpuEmitter, delta: number): FrameParams {
  const previousPhase = clock.phase;
  const phase = (previousPhase + delta / emitter.lifetime) % 1;
  if (clock.isClear) {
    clock.cycle = 0;
  } else if (phase < previousPhase) {
    if (emitter.oneShot) clock.emitting = false;
    clock.cycle++;
  }
  clock.isClear = false;
  clock.phase = phase;
  return {
    emitting: clock.emitting,
    systemPhase: f(phase),
    previousPhase: f(previousPhase),
    delta: f(delta),
    cycle: clock.cycle,
  };
}
