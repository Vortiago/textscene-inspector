/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import { GlowBlendMode } from '../../godot/rendering/environment/glow.js';
import { FORWARD_LUMINANCE_MULTIPLIER } from '../../godot/rendering/environment/toneMapping.js';

/** `ToneMapper::TonemapSettings` (`tone_mapper.h:166-208`), its textures and view count left out. */
export interface ToneMapSettings {
  readonly glow?: {
    readonly mode: number;
    readonly intensity: number;
    readonly mapStrength: number;
    readonly levels: readonly number[];
    /** The size of the glow texture's first level. */
    readonly textureSize: readonly [number, number];
  };
  readonly toneMapper: number;
  readonly toneMapperParams: readonly [number, number, number, number];
  readonly exposure: number;
  readonly white: number;
  /** The auto exposure's `scale`, or nothing without one. */
  readonly autoExposureScale?: number;
  /** Brightness, contrast and saturation, or nothing while the adjustments are off. */
  readonly adjustments?: readonly [number, number, number];
  readonly usesColorCorrection: boolean;
  readonly usesFxaa: boolean;
  readonly usesDebanding: boolean;
  /** The size of the frame the pass reads. */
  readonly textureSize: readonly [number, number];
  readonly convertsToSrgb: boolean;
}

/** `TONEMAP_FLAG_*` (`tone_mapper.h:72-80`). */
const FLAG = {
  USE_BCS: 1 << 0,
  USE_GLOW: 1 << 1,
  USE_AUTO_EXPOSURE: 1 << 2,
  USE_COLOR_CORRECTION: 1 << 3,
  USE_FXAA: 1 << 4,
  USE_8_BIT_DEBANDING: 1 << 5,
  CONVERT_TO_SRGB: 1 << 6,
} as const;

/** `params.flags` for `settings`, which the pass folds as a literal (`tone_mapper.cpp:126-171`). */
export function toneMapFlags(settings: ToneMapSettings): number {
  return (
    (settings.adjustments ? FLAG.USE_BCS : 0) |
    (settings.glow ? FLAG.USE_GLOW : 0) |
    (settings.autoExposureScale === undefined ? 0 : FLAG.USE_AUTO_EXPOSURE) |
    (settings.usesColorCorrection ? FLAG.USE_COLOR_CORRECTION : 0) |
    (settings.usesFxaa ? FLAG.USE_FXAA : 0) |
    (settings.usesDebanding ? FLAG.USE_8_BIT_DEBANDING : 0) |
    (settings.convertsToSrgb ? FLAG.CONVERT_TO_SRGB : 0)
  );
}

/** `TonemapSettings`' glow levels when no glow sets them (`tone_mapper.h:171`). */
const NO_GLOW_LEVELS: readonly number[] = [1, 0.8, 0.4, 0.1, 0, 0, 0];

/**
 * `params.glow_levels`, which the tone map folds as literals.
 * @perFrame
 */
export const toneMapGlowLevels = (settings: ToneMapSettings) => settings.glow?.levels ?? NO_GLOW_LEVELS;

/**
 * `params.glow_mode`, which the tone map folds as a literal.
 * @perFrame
 */
export const toneMapGlowMode = (settings: ToneMapSettings) => settings.glow?.mode ?? GlowBlendMode.SCREEN;

/** The push constant `tonemapper` fills from `settings` (`tone_mapper.cpp:126-171`), but the literals. */
export function toneMapParams(settings: ToneMapSettings): Record<string, unknown> {
  const { glow, adjustments, autoExposureScale } = settings;
  const [width, height] = settings.textureSize;
  return {
    'params.bcs': new THREE.Vector3(...(adjustments ?? [1, 1, 1])),
    'params.pixel_size': new THREE.Vector2(1 / width, 1 / height),
    'params.glow_texture_size': new THREE.Vector2(...(glow?.textureSize ?? [0, 0])),
    'params.glow_intensity': glow?.intensity ?? 0.3,
    'params.glow_map_strength': glow?.mapStrength ?? 0,
    'params.exposure': settings.exposure,
    'params.white': settings.white,
    'params.auto_exposure_scale': autoExposureScale ?? 0.5,
    'params.luminance_multiplier': FORWARD_LUMINANCE_MULTIPLIER,
    'params.tonemapper_params': new THREE.Vector4(...settings.toneMapperParams),
  };
}
