import { fposmod } from '../math/doubleMath.js';
import { GodotRandomPCG } from '../math/randomPcg.js';
import { storedReal } from '../math/real.js';
import type { Vector2 } from '../math/vector.js';
import { variant } from '../variant/value/variant.js';
import { variantHash } from '../variant/variantHash.js';

// tile_map_layer.cpp:2705-2720
export function tileAnimationEnds(animation: { durations: readonly number[]; speed: number }): Float32Array {
  const { durations } = animation;
  const speed = storedReal(animation.speed);
  const ends = new Float32Array(durations.length);
  let total = 0;
  for (let frame = 0; frame < durations.length; frame++) {
    const duration = storedReal(durations[frame] ?? 1);
    total = storedReal(total + duration);
    ends[frame] = total / speed;
  }
  return ends;
}

// tile_map_layer.cpp:376-381,2707
export function tileAnimationOffset(position: Vector2, instanceId: bigint, length: number): number {
  const seed = variantHash(variant('ARRAY', [variant('VECTOR2', position), variant('INT', instanceId)]));
  return storedReal(new GodotRandomPCG(seed).randf() * length);
}

// renderer_canvas_render_rd.cpp:2879-2886
/** @perFrame */
export function tileFrameAt(ends: Float32Array, offset: number, time: number): number {
  const length = ends[ends.length - 1]!;
  const local = fposmod(time - offset, length);
  if (!Number.isFinite(length) || !(local >= 0 && local < length)) return -1;
  let first = 0;
  let past = ends.length;
  while (first < past) {
    const mid = (first + past) >>> 1;
    if (local < ends[mid]!) past = mid;
    else first = mid + 1;
  }
  return first;
}
