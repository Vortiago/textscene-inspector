/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { vector3Length, type Vector3 } from '../../math/vector.js';
import { MAX_LIGHTS_PER_OBJECT } from '../forwardLimits.js';

/** The lights of one type an object keeps when more reach it: the ones with the lowest scores. */
export class ObjectLights {
  /** Written only by `clear` and `offer`: how many entries of `lights` the object keeps. */
  count = 0;
  readonly lights = new Int32Array(MAX_LIGHTS_PER_OBJECT);
  private readonly scores = new Float32Array(MAX_LIGHTS_PER_OBJECT);

  /** @perFrame */
  clear(): void {
    this.count = 0;
  }

  /** @perFrame renderer_scene_cull.cpp:2990-3036 */
  offer(light: number, score: number): void {
    const slot = this.count < MAX_LIGHTS_PER_OBJECT ? this.count++ : this.slotWorseThan(Math.fround(score));
    if (slot < 0) return;
    this.lights[slot] = light;
    this.scores[slot] = score;
  }

  /** The slot of the worst light, the last of equals, or -1 when `score` does not beat it. */
  private slotWorseThan(score: number): number {
    let worst = 0;
    for (let slot = 1; slot < MAX_LIGHTS_PER_OBJECT; slot++)
      if (this.scores[slot]! >= this.scores[worst]!) worst = slot;
    return score < this.scores[worst]! ? worst : -1;
  }
}

interface Box {
  readonly min: Vector3;
  readonly max: Vector3;
}

const { fround } = Math;
const LEAST_REACH = fround(0.01);

/** @perFrame renderer_scene_cull.cpp:2967-2976 */
export function objectLightScore(object: Box, light: Box, range: number, energy: number): number {
  const x = centreOf(object.min.x, object.max.x) - centreOf(light.min.x, light.max.x);
  const y = centreOf(object.min.y, object.max.y) - centreOf(light.min.y, light.max.y);
  const z = centreOf(object.min.z, object.max.z) - centreOf(light.min.z, light.max.z);
  return (
    vector3Length(fround(x), fround(y), fround(z)) /
    Math.max(LEAST_REACH, fround(fround(range) * fround(energy)))
  );
}

/**
 * Whether an object pairs with a light. Two boxes that only touch do not overlap.
 * @canonical Whether two boxes pair in Godot's scene cull
 * @perFrame renderer_scene_cull.h:828, aabb.h:160-177
 */
export function boxesOverlap({ min, max }: Box, other: Box): boolean {
  return (
    fround(min.x) < endOf(other.min.x, other.max.x) &&
    fround(other.min.x) < endOf(min.x, max.x) &&
    fround(min.y) < endOf(other.min.y, other.max.y) &&
    fround(other.min.y) < endOf(min.y, max.y) &&
    fround(min.z) < endOf(other.min.z, other.max.z) &&
    fround(other.min.z) < endOf(min.z, max.z)
  );
}

/** Rounded to 32 bits at each step: without that, lights set out evenly tie where Godot's do not. */
function centreOf(min: number, max: number): number {
  // aabb.h:131-133
  return fround(fround(min) + fround(sizeOf(min, max) * 0.5));
}

function endOf(min: number, max: number): number {
  return max === Infinity ? max : fround(fround(min) + sizeOf(min, max));
}

function sizeOf(min: number, max: number): number {
  return fround(fround(max) - fround(min));
}
