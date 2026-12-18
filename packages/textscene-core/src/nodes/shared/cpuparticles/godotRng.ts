/**
 * The random sources a CPU particle emitter draws from beside `GodotRandomPCG`, ported bit-exactly:
 * the frozen pose is one specific draw from the stream, so a uniform substitute
 * puts the sparks in the wrong places. CPUParticles2D and CPUParticles3D share them.
 *
 * Derived from Godot Engine (`scene/2d/cpu_particles_2d.cpp` and
 * `scene/3d/cpu_particles_3d.cpp`). The Godot portions are used under the MIT licence:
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
 */

/** A `uint32` seed passed by reference, the way `rand_from_seed` takes it. */
export interface SeedRef {
  value: number;
}

/**
 * `rand_from_seed` (`cpu_particles_2d.cpp:694-707`, `cpu_particles_3d.cpp:635-648`): a Park–Miller
 * minimal standard generator using Schrage's trick to stay inside 32-bit arithmetic, threaded through
 * the per-frame update (`cpu_particles_2d.cpp:1072-1109`). Advances `state.value` in place and
 * returns the new state scaled to 0..1, rounded as the `real_t` the engine returns.
 * @perFrame
 */
export function randFromSeed(state: SeedRef): number {
  let s = state.value | 0;
  if (s === 0) s = 305420679;
  const k = Math.trunc(s / 127773);
  s = 16807 * (s - k * 127773) - 2836 * k;
  if (s < 0) s += 2147483647;
  state.value = s >>> 0;
  return Math.fround((state.value % 65536) / 65535.0);
}

/**
 * `idhash` (`cpu_particles_2d.cpp:687-692`, `cpu_particles_3d.cpp:628-633`): the xor-multiply avalanche that
 * only `randomness_ratio` uses, to jitter a particle's restart phase
 * (`cpu_particles_2d.cpp:860`).
 * @perFrame
 */
export function idhash(x: number): number {
  let h = x >>> 0;
  h = Math.imul((h >>> 16) ^ h, 0x45d9f3b) >>> 0;
  h = Math.imul((h >>> 16) ^ h, 0x45d9f3b) >>> 0;
  return ((h >>> 16) ^ h) >>> 0;
}
