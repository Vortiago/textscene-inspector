import { GlowBlendMode } from '../../godot/rendering/environment/glow.js';
import type { EnvironmentSettings } from './types';

/** An Environment's glow as `render_buffers_post_process` reads it: Godot's setters clamp none of it. */
export interface GlowParams {
  /** The seven level weights, finest first, normalised under `glow_normalized`. */
  levels: number[];
  hdrThreshold: number;
  hdrScale: number;
  bloom: number;
  luminanceCap: number;
  strength: number;
  /** `glow_mix` under MIX, `glow_intensity` otherwise (`renderer_scene_render_rd.cpp:699-703`). */
  intensity: number;
  blendMode: number;
  /** The `glow_map` reference the tone map samples, resolved by the render layer. */
  map: string | undefined;
  /** Zero without a map, as Godot sets it (`renderer_scene_render_rd.cpp:705-710`). */
  mapStrength: number;
}

/** Godot draws no glow level at or below this weight (`renderer_scene_render_rd.cpp:587`). */
const GLOW_LEVEL_CUTOFF = 0.01;

/** Null when the environment draws no glow: none enabled, or no level weighted above the cutoff. */
export function glowParamsFor(settings: EnvironmentSettings): GlowParams | null {
  const glow = settings.glow;
  if (!glow || !glow.levels.some((weight) => weight > GLOW_LEVEL_CUTOFF)) return null;
  return {
    levels: glow.levels,
    hdrThreshold: glow.hdrThreshold,
    hdrScale: glow.hdrScale,
    bloom: glow.bloom,
    luminanceCap: glow.luminanceCap,
    strength: glow.strength,
    intensity: glow.blendMode === GlowBlendMode.MIX ? glow.mix : glow.intensity,
    blendMode: glow.blendMode,
    map: glow.map,
    mapStrength: glow.map ? glow.mapStrength : 0,
  };
}

/** Godot skips the map at or below this strength (`tonemap.glsl:885`). */
const GLOW_MAP_EPSILON = 0.001;

/** Whether the tone map scales the glow by `glow_map`. */
export function samplesGlowMap(params: GlowParams): boolean {
  return params.mapStrength > GLOW_MAP_EPSILON;
}
