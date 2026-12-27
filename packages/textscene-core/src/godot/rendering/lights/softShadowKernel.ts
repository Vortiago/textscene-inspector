import type { EnumValue } from '../../classdb/enumNames.js';
import { storedReal as f } from '../../math/real.js';

/** scene_forward_clustered.glsl:2298,2541, scene_forward_lights_inc.glsl:473,608,779,858 */
export const MIN_SHADOW_OPACITY = 0.001;

/** `RS::ShadowQuality` rendering_server.h:622-630 */
export const ShadowQualityLevel = {
  HARD: 0,
  SOFT_VERY_LOW: 1,
  SOFT_LOW: 2,
  SOFT_MEDIUM: 3,
  SOFT_HIGH: 4,
  SOFT_ULTRA: 5,
} as const;

/** One `RS::ShadowQuality` of a soft shadow filter: the taps of its kernels and the PCF's spread. */
export interface ShadowQuality {
  /** The quality the row is, which the Compatibility filter reads in place of the taps. */
  readonly level: EnumValue<typeof ShadowQualityLevel>;
  /** `soft_shadow_samples`: the PCF taps. With none, the lookup takes one compared tap. */
  readonly softShadowSamples: number;
  /** `penumbra_shadow_samples`: the taps of a soft shadow's blocker search and of its penumbra. */
  readonly penumbraShadowSamples: number;
  /** `shadows_quality_radius`: the PCF kernel's radius, in atlas texels per unit of `shadow_blur`. */
  readonly radius: number;
}

/** `RS::ShadowQuality` renderer_scene_render_rd.cpp:1147-1223 */
export const SHADOW_QUALITIES: readonly ShadowQuality[] = [
  { level: ShadowQualityLevel.HARD, softShadowSamples: 0, penumbraShadowSamples: 4, radius: 1 },
  { level: ShadowQualityLevel.SOFT_VERY_LOW, softShadowSamples: 1, penumbraShadowSamples: 4, radius: 1.5 },
  { level: ShadowQualityLevel.SOFT_LOW, softShadowSamples: 4, penumbraShadowSamples: 8, radius: 2 },
  { level: ShadowQualityLevel.SOFT_MEDIUM, softShadowSamples: 8, penumbraShadowSamples: 12, radius: 2 },
  { level: ShadowQualityLevel.SOFT_HIGH, softShadowSamples: 16, penumbraShadowSamples: 24, radius: 3 },
  { level: ShadowQualityLevel.SOFT_ULTRA, softShadowSamples: 32, penumbraShadowSamples: 32, radius: 4 },
];

/** The `RS::ShadowQuality` values a `soft_shadow_filter_quality` setting may hold. */
export const SHADOW_QUALITY_LEVELS: readonly number[] = SHADOW_QUALITIES.map(({ level }) => level);

/** rendering_server.cpp:3706, :3710 */
export const DEFAULT_SHADOW_QUALITY_LEVEL = ShadowQualityLevel.SOFT_LOW;

/** Soft Low's row, for a shadow drawn outside a project. */
export const DEFAULT_SHADOW_QUALITY = SHADOW_QUALITIES[DEFAULT_SHADOW_QUALITY_LEVEL]!;

/** `get_vogel_disk`'s `golden_angle` (`renderer_scene_render_rd.cpp:46`): 2.4, not the true 2.39996. */
const VOGEL_GOLDEN_ANGLE = 2.4;

/**
 * The `count` taps of `get_vogel_disk` (`renderer_scene_render_rd.cpp:45-55`), each `[x, y]` in units
 * of the kernel's radius. Each value is the float Godot computes and stores.
 */
export function vogelDisk(count: number): [number, number][] {
  return Array.from({ length: count }, (_, i) => {
    const r = f(f(Math.sqrt(f(i + 0.5))) / f(Math.sqrt(count)));
    const theta = f(i * f(VOGEL_GOLDEN_ANGLE));
    return [f(f(Math.cos(theta)) * r), f(f(Math.sin(theta)) * r)];
  });
}
