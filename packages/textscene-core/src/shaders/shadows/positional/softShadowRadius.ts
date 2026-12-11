import type { PositionalSoftShadow } from '../../../godot/rendering/lights/positionalShadow.js';

/** `soft_shadow_scale`, or minus `soft_shadow_size * soft_shadow_scale` for a blocker search. */
export function softShadowRadius({ size, scale }: PositionalSoftShadow): number {
  return size > 0 ? -size * scale : scale;
}
