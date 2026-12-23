/**
 * Godot's `DynamicBVH`, as far as it decides the order in which an instance pairs with others.
 *
 * Derived from Godot Engine (`core/math/dynamic_bvh.h` and `dynamic_bvh.cpp`). The Godot portions
 * are used under the MIT licence:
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
 * `DynamicBVH` is based on Bullet's `btDbvt` by Nathanael Presson. This is an altered version: it
 * only inserts leaves and reads their order. Bullet's notice:
 *
 *   Bullet Continuous Collision Detection and Physics Library
 *   Copyright (c) 2003-2013 Erwin Coumans  http://bulletphysics.org
 *
 *   This software is provided 'as-is', without any express or implied warranty.
 *   In no event will the authors be held liable for any damages arising from the use of this software.
 *   Permission is granted to anyone to use this software for any purpose,
 *   including commercial applications, and to alter it and redistribute it freely,
 *   subject to the following restrictions:
 *
 *   1. The origin of this software must not be misrepresented; you must not claim that you wrote the original software. If you use this software in a product, an acknowledgment in the product documentation would be appreciated but is not required.
 *   2. Altered source versions must be plainly marked as such, and must not be misrepresented as being the original software.
 *   3. This notice may not be removed or altered from any source distribution.
 */

import type { Vector3 } from './vector.js';

/** The child of a leaf, and the box after the last one. */
const NONE = -1;

/** The tree Godot finds an instance's pairs in, as far as it decides their order. */
export class DynamicBvh {
  /** Six numbers to a node: its least corner, then its greatest. */
  private readonly bounds: number[] = [];
  /** The first child of each node, which the second one follows. */
  private readonly childOf: number[] = [];
  private readonly boxOf: number[] = [];
  /** The box a query lists after each box. */
  private readonly nextOf: number[] = [];
  private boxCount = 0;

  /** @perFrame */
  clear(): void {
    this.boxCount = 0;
  }

  /** @perFrame dynamic_bvh.cpp:61-98, 332-346 */
  insert(min: Vector3, max: Vector3): void {
    const box = this.boxCount++;
    const leaf = box * 2;
    this.writeLeaf(leaf, box);
    this.writeBounds(leaf, min, max);
    this.nextOf[box] = NONE;
    if (box > 0) this.join(this.nearestLeaf(leaf), leaf);
  }

  /**
   * Writes the place of each box, in the order `PairInstances` pairs the ones a query meets.
   * @perFrame renderer_scene_cull.h:816-871
   */
  writeRanks(ranks: number[]): void {
    let rank = 0;
    for (let box = this.boxCount > 0 ? 0 : NONE; box !== NONE; box = this.nextOf[box]!) ranks[box] = rank++;
  }

  /** The leaf the new `leaf` joins. Every node above it grows to hold the new one. */
  private nearestLeaf(leaf: number): number {
    let node = 0;
    while (this.childOf[node] !== NONE) {
      this.grow(node, leaf);
      const child = this.childOf[node]!;
      node = this.distance(leaf, child) < this.distance(leaf, child + 1) ? child : child + 1;
    }
    return node;
  }

  /** Makes `node` the parent of the box it holds and of `leaf`, which takes the place after it. */
  private join(node: number, leaf: number): void {
    const held = leaf - 1;
    const heldBox = this.boxOf[node]!;
    this.writeLeaf(held, heldBox);
    for (let at = 0; at < 6; at++) this.bounds[held * 6 + at] = this.bounds[node * 6 + at]!;
    this.childOf[node] = held;
    this.grow(node, leaf);
    const box = this.boxOf[leaf]!;
    this.nextOf[box] = this.nextOf[heldBox]!;
    this.nextOf[heldBox] = box;
  }

  private writeLeaf(node: number, box: number): void {
    this.childOf[node] = NONE;
    this.boxOf[node] = box;
  }

  /** Godot holds a box by its size, so the greatest corner rounds twice. */
  private writeBounds(node: number, min: Vector3, max: Vector3): void {
    const { bounds } = this;
    const at = node * 6;
    const x = (bounds[at] = Math.fround(min.x));
    const y = (bounds[at + 1] = Math.fround(min.y));
    const z = (bounds[at + 2] = Math.fround(min.z));
    bounds[at + 3] = Math.fround(x + Math.fround(max.x - x));
    bounds[at + 4] = Math.fround(y + Math.fround(max.y - y));
    bounds[at + 5] = Math.fround(z + Math.fround(max.z - z));
  }

  private grow(node: number, leaf: number): void {
    const { bounds } = this;
    for (let axis = 0; axis < 3; axis++) {
      const min = node * 6 + axis;
      const max = min + 3;
      bounds[min] = Math.min(bounds[min]!, bounds[leaf * 6 + axis]!);
      bounds[max] = Math.max(bounds[max]!, bounds[leaf * 6 + axis + 3]!);
    }
  }

  /** dynamic_bvh.h:118-121 */
  private distance(a: number, b: number): number {
    return Math.fround(
      Math.fround(this.distanceAlong(a, b, 0) + this.distanceAlong(a, b, 1)) + this.distanceAlong(a, b, 2)
    );
  }

  private distanceAlong(a: number, b: number, axis: number): number {
    return Math.abs(Math.fround(this.cornerSum(a, axis) - this.cornerSum(b, axis)));
  }

  private cornerSum(node: number, axis: number): number {
    const at = node * 6 + axis;
    return Math.fround(this.bounds[at]! + this.bounds[at + 3]!);
  }
}
