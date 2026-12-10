import type { PositionalSoftShadow } from '../../../godot/rendering/lights/positionalShadow.js';

/**
 * The PCF kernel's radius, `soft_shadow_scale`, or minus the penumbra's spread,
 * `soft_shadow_size * soft_shadow_scale`, for a light that searches for blockers. Never negative
 * for PCF, as a light with a size and no blur filters (`positionalSoftShadow`).
 */
export function softShadowRadius({ size, scale }: PositionalSoftShadow): number {
  return size > 0 ? -size * scale : scale;
}
