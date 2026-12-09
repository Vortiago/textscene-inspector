/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { int, max, min, vec4 } from 'three/tsl';
import { COPY_GAUSSIAN_KERNEL } from '../../godot/rendering/copyEffects.js';

type Int = ReturnType<typeof int>;
type Vec4 = ReturnType<typeof vec4>;

/**
 * `copy.glsl:98-105`: a cache pair shares one clamped centre, so past an edge reads alternate two texels.
 * @notPerFrame a pass is built once per renderer
 */
export function pairedEdge(texel: Int, size: Int, origin: Int | number = 0): Int {
  const odd = texel.sub(origin as never).bitAnd(1);
  return max(min(texel.sub(odd) as never, max(size.sub(2) as never, 0 as never) as never), 0 as never).add(
    odd as never
  ) as unknown as Int;
}

/**
 * `copy.glsl`'s plain gaussian taps in Godot's order, as a float sum rounds by order (`copy.glsl:127-133`).
 * @notPerFrame a pass is built once per renderer
 */
export function blurred(tap: (offset: number) => Vec4): Vec4 {
  const weighted = (offset: number) => tap(offset).mul(COPY_GAUSSIAN_KERNEL[Math.abs(offset)]!);
  let sum = weighted(0);
  for (let step = 1; step < COPY_GAUSSIAN_KERNEL.length; step++) sum = sum.add(weighted(step));
  for (let step = 1; step < COPY_GAUSSIAN_KERNEL.length; step++) sum = sum.add(weighted(-step));
  return sum as unknown as Vec4;
}
