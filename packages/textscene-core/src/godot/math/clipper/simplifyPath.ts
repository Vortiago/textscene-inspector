/*
 * Ported from Clipper2 (thirdparty/clipper2 in Godot 4.6.3), Copyright (c) 2010-2025 Angus Johnson,
 * under the Boost Software License 1.0. See THIRD-PARTY-NOTICES.md.
 */

import { spendGeometryWork } from '../geometryWork.js';
import type { Vector2 } from '../vector.js';
import { squaredDistanceFromLine } from './gridGeometry.js';

/** `path` without the corners closer than `epsilon` to the line through their neighbours. */
// clipper.h:638
export function simplifyPath(path: readonly Vector2[], epsilon: number): readonly Vector2[] {
  if (path.length < 4) return path;
  const kept = new KeptCorners(path);
  const limit = epsilon * epsilon;
  const distances = path.map((_corner, i) => kept.squaredDistance(i));

  let current = 0;
  for (;;) {
    if (distances[current]! > limit) {
      const start = current;
      do current = kept.next(current);
      while (current !== start && distances[current]! > limit);
      if (current === start) break;
    }
    const next = kept.next(current);
    if (next === kept.previous(current)) break;

    const dropped = distances[next]! < distances[current]! ? next : current;
    const previous = kept.previous(dropped);
    current = kept.next(dropped);
    kept.drop(dropped);
    distances[current] = kept.squaredDistance(current);
    distances[previous] = kept.squaredDistance(previous);
  }
  return path.filter((_corner, i) => kept.has(i));
}

/** The corners of a closed path that no step has dropped, by index. */
class KeptCorners {
  private readonly isDropped: boolean[];

  constructor(private readonly path: readonly Vector2[]) {
    this.isDropped = path.map(() => false);
  }

  has(index: number): boolean {
    return !this.isDropped[index];
  }

  drop(index: number): void {
    this.isDropped[index] = true;
  }

  next(index: number): number {
    return this.step(index, 1);
  }

  previous(index: number): number {
    return this.step(index, this.path.length - 1);
  }

  squaredDistance(index: number): number {
    const { path } = this;
    return squaredDistanceFromLine(path[index]!, path[this.previous(index)]!, path[this.next(index)]!);
  }

  private step(index: number, by: number): number {
    let at = index;
    do {
      spendGeometryWork(1);
      at = (at + by) % this.path.length;
    } while (this.isDropped[at]);
    return at;
  }
}
