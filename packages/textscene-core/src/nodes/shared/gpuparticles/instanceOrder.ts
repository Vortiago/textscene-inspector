/**
 * The order the copy shader draws the particle slots in (`particles_copy.glsl:78-140`): the index
 * order, the lifetime order of the system phase, or the order along the view axis.
 *
 * Derived from Godot Engine (`servers/rendering/renderer_rd/shaders/particles_copy.glsl` and `servers/rendering/renderer_rd/storage_rd/particles_storage.cpp`), used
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

/** What the order reads of the settled particles. */
export interface OrderInput {
  /** The system phase after the last step. */
  readonly phase: number;
  /** The particle index of each live particle. */
  readonly indices: Int32Array;
}

/** The storage an order reuses, a place for each particle of the emitter. */
export interface OrderScratch {
  /** The live rows in draw order, once an order has written them. */
  readonly rows: Int32Array;
  /** Each live row's sort key. */
  readonly keys: Float64Array;
  /** The other half of each merge. */
  readonly spare: Int32Array;
}

/**
 * @canonical The storage a particle draw order reuses
 * @notPerFrame runs once for each emitter amount
 */
export function orderScratch(amount: number): OrderScratch {
  return { rows: new Int32Array(amount), keys: new Float64Array(amount), spare: new Int32Array(amount) };
}

/**
 * The live rows oldest first, as the shader reads the slots of `amount` particles.
 * @perFrame
 */
export function orderByLifetime(input: OrderInput, amount: number, scratch: OrderScratch): void {
  const split = lifetimeSplit(input.phase, amount);
  for (let row = 0; row < input.indices.length; row++)
    scratch.keys[row] = lifetimeSlot(input.indices[row]!, split, amount);
  sortRowsByKey(scratch, input.indices.length);
}

/**
 * The live rows newest first.
 * @perFrame
 */
export function orderByReverseLifetime(input: OrderInput, amount: number, scratch: OrderScratch): void {
  const split = lifetimeSplit(input.phase, amount);
  for (let row = 0; row < input.indices.length; row++)
    scratch.keys[row] = amount - 1 - lifetimeSlot(input.indices[row]!, split, amount);
  sortRowsByKey(scratch, input.indices.length);
}

/**
 * The slot the shader starts reading from at `phase`.
 * @perFrame
 */
function lifetimeSplit(phase: number, amount: number): number {
  return (Math.min(Math.trunc(amount * phase), amount - 1) + 1) % amount;
}

/**
 * The slot a particle is drawn at: the inverse of the shader's read, which starts `split` in and wraps.
 * @perFrame
 */
function lifetimeSlot(particle: number, split: number, amount: number): number {
  return particle >= split ? particle - split : particle + amount - split;
}

/**
 * Sorts the first `count` rows by `scratch.keys`, stable, as a merge sort in the scratch's own storage.
 * @canonical A stable particle sort with no garbage
 * @perFrame
 */
export function sortRowsByKey(scratch: OrderScratch, count: number): void {
  const { keys } = scratch;
  let from = scratch.rows;
  let to = scratch.spare;
  for (let row = 0; row < count; row++) from[row] = row;
  for (let width = 1; width < count; width *= 2) {
    for (let start = 0; start < count; start += 2 * width)
      mergeRuns(from, to, keys, start, Math.min(start + width, count), Math.min(start + 2 * width, count));
    const merged = to;
    to = from;
    from = merged;
  }
  // A loop, not `set` of a `subarray`: no view object each frame.
  if (from !== scratch.rows) for (let row = 0; row < count; row++) scratch.rows[row] = from[row]!;
}

/** @perFrame */
function mergeRuns(
  from: Int32Array,
  to: Int32Array,
  keys: Float64Array,
  start: number,
  middle: number,
  end: number
): void {
  let left = start;
  let right = middle;
  for (let at = start; at < end; at++) {
    const takesLeft = right >= end || (left < middle && keys[from[left]!]! <= keys[from[right]!]!);
    to[at] = takesLeft ? from[left++]! : from[right++]!;
  }
}
