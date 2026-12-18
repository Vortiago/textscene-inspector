/**
 * Godot's `RandomPCG`, ported bit-exactly: a stream that differs by one draw gives a different
 * result, so a uniform substitute is wrong. Shared by the CPU particle emitters and the scene tile
 * placeholder colours.
 *
 * Derived from Godot Engine (`core/math/random_pcg.h` and `thirdparty/misc/pcg.cpp`). The Godot
 * portions are used under the MIT licence:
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
 * The PCG algorithm itself (`pcg32_random_r` / `pcg32_srandom_r`) originates
 * with pcg-random.org and is Apache-2.0 licensed; Godot vendors it under
 * `thirdparty/misc/`. See THIRD-PARTY-NOTICES.md.
 */

import { CMP_EPSILON, TAU } from './math.js';

/** `6364136223846793005`, the PCG multiplier, as its high and low words. */
const MULTIPLIER_HIGH = 0x5851f42d;
const MULTIPLIER_LOW = 0x4c957f2d;
/** `pcg.inc`, `(PCG_DEFAULT_INC_64 << 1) | 1`, which `pcg32_srandom_r` fixes, as its high and low words. */
const INC_HIGH = 0x280af6fd;
const INC_LOW = 0xeecf029f;
const WORD = 2 ** 32;

/** Godot's `RandomPCG` (random_pcg.h): two `uint32` state words, not a bigint, which allocates each draw. */
export class GodotRandomPCG {
  private high = 0;
  private low = 0;

  constructor(seed: number | bigint = 0) {
    this.seed(seed);
  }

  /**
   * `pcg32_srandom_r(&pcg, seed, DEFAULT_INC)`: start from zero state, step once,
   * add the seed, step again. The two warm-up steps stop a small seed (a particle
   * index) from giving neighbouring particles a near-identical first draw.
   * @perFrame
   */
  seed(seed: number | bigint): void {
    this.high = 0;
    this.low = 0;
    this.step();
    if (typeof seed === 'bigint') this.add(Number((seed >> 32n) & 0xffffffffn), Number(seed & 0xffffffffn));
    else this.add(Math.floor(seed / WORD) >>> 0, seed >>> 0);
    this.step();
  }

  /** `RandomPCG::rand()`: one `pcg32_random_r` output word, a `uint32`. @perFrame */
  rand(): number {
    return this.step();
  }

  /**
   * `RandomPCG::randf()`, not `rand() / 2^32`: Godot builds the float from two
   * draws, the first giving a binary exponent through its leading-zero count and
   * the second the mantissa. One draw would desynchronise every later value.
   * @perFrame
   */
  randf(): number {
    const protoExponent = this.step();
    if (protoExponent === 0) return 0;
    const significand = (this.step() | 0x80000001) >>> 0;
    // `std::ldexp((float)significand, -32 - CLZ32(proto))`. The float32 cast is
    // observable: the significand carries 32 bits and a float keeps 24.
    return Math.fround(significand) * 2 ** (-32 - Math.clz32(protoExponent));
  }

  /** `RandomPCG::randd()`: the exponent from leading zeros, then the high and low significand words. */
  randd(): number {
    const protoExponent = this.step();
    if (protoExponent === 0) return 0;
    const high = (this.step() | 0x80000000) >>> 0;
    const low = (this.step() | 1) >>> 0;
    // One rounding of the 64-bit significand to a double, as `(double)uint64_t` rounds it.
    return (high * WORD + low) * 2 ** (-64 - Math.clz32(protoExponent));
  }

  /** `pcg32_boundedrand_r`: a draw below `bound`, drawing again under the threshold that keeps it uniform. */
  boundedRand(bound: number): number {
    const threshold = (2 ** 32 - bound) % bound;
    for (;;) {
      const draw = this.step();
      if (draw >= threshold) return draw % bound;
    }
  }

  /** `RandomPCG::random(double, double)` (random_pcg.cpp:68). */
  randomDouble(from: number, to: number): number {
    return this.randd() * (to - from) + from;
  }

  /** `RandomPCG::random(int, int)` (random_pcg.cpp:76): inclusive of both ends, in either order. */
  randomInt(from: number, to: number): number {
    if (from === to) return from;
    const min = Math.min(from, to);
    const difference = (Math.max(from, to) - min) >>> 0;
    if (difference === 0xffffffff) return (this.step() + min) | 0;
    return (this.boundedRand(difference + 1) + min) | 0;
  }

  /** `RandomPCG::randfn(double, double)`: Box-Muller over two `randd` draws, the first kept off zero. */
  randfn(mean: number, deviation: number): number {
    let first = this.randd();
    if (first < CMP_EPSILON) first += CMP_EPSILON;
    return mean + deviation * (Math.cos(TAU * this.randd()) * Math.sqrt(-2 * Math.log(first)));
  }

  /** `pcg32_random_r`: advance the state, return the XSH-RR output word. */
  private step(): number {
    const { high, low } = this;
    this.multiplyAdd();
    // `((old >> 18) ^ old) >> 27`, low word, and `old >> 59`.
    const shiftedLow = (low ^ ((low >>> 18) | (high << 14))) >>> 0;
    const shiftedHigh = (high ^ (high >>> 18)) >>> 0;
    const xorshifted = ((shiftedLow >>> 27) | (shiftedHigh << 5)) >>> 0;
    const rot = high >>> 27;
    return ((xorshifted >>> rot) | (xorshifted << ((0 - rot) & 31))) >>> 0;
  }

  /** `state = state * MULTIPLIER + inc`, modulo 2^64, over 16-bit limbs so no product loses a bit. */
  private multiplyAdd(): void {
    const a0 = this.low & 0xffff;
    const a1 = this.low >>> 16;
    const a2 = this.high & 0xffff;
    const a3 = this.high >>> 16;
    const b0 = MULTIPLIER_LOW & 0xffff;
    const b1 = MULTIPLIER_LOW >>> 16;
    const b2 = MULTIPLIER_HIGH & 0xffff;
    const b3 = MULTIPLIER_HIGH >>> 16;
    let c0 = a0 * b0 + (INC_LOW & 0xffff);
    let c1 = (c0 >>> 16) + a1 * b0 + a0 * b1 + (INC_LOW >>> 16);
    // Each sum stays below 2^53, so it is exact before its carry moves up.
    let c2 = Math.floor(c1 / 0x10000) + a2 * b0 + a1 * b1 + a0 * b2 + (INC_HIGH & 0xffff);
    const c3 = Math.floor(c2 / 0x10000) + a3 * b0 + a2 * b1 + a1 * b2 + a0 * b3 + (INC_HIGH >>> 16);
    c0 &= 0xffff;
    c1 %= 0x10000;
    c2 %= 0x10000;
    this.low = ((c1 << 16) | c0) >>> 0;
    this.high = (((c3 % 0x10000) << 16) | c2) >>> 0;
  }

  /** `state += seed`, modulo 2^64. */
  private add(high: number, low: number): void {
    const sum = this.low + low;
    this.low = sum >>> 0;
    this.high = (this.high + high + (sum >= WORD ? 1 : 0)) >>> 0;
  }
}
