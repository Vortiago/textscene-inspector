/**
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import * as THREE from 'three';
import {
  GLOW_LEVEL_WEIGHT_EPSILON,
  GlowBlendMode,
  TONEMAP_DEFAULT_GLOW_LEVELS,
} from '../../godot/rendering/environment/glow.js';
import {
  FORWARD_LUMINANCE_MULTIPLIER,
  resolvedWhite,
  TONEMAP_AGX_CONTRAST_DEFAULT,
  TONEMAP_FLAG,
  toneMapperParams,
} from '../../godot/rendering/environment/toneMapping.js';
import type { PostProcessSettings } from './postProcess.js';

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

/** An Environment's `tonemap_mode`, `tonemap_exposure`, its white and `tonemap_agx_contrast`. */
export interface EnvironmentToneMap {
  /** A `ToneMapper` value. */
  readonly mode: number;
  readonly exposure: number;
  /** `tonemap_agx_white` under AgX, `tonemap_white` under every other mode (`environment.cpp:253`). */
  readonly white: number;
  readonly agxContrast?: number;
}

/** The tone map fields of a post process for `toneMap` (`environment_storage.cpp:274-344`). */
export function environmentToneMap({
  mode,
  exposure,
  white,
  agxContrast = TONEMAP_AGX_CONTRAST_DEFAULT,
}: EnvironmentToneMap): Pick<PostProcessSettings, 'toneMapper' | 'toneMapperParams' | 'exposure' | 'white'> {
  return {
    toneMapper: mode,
    toneMapperParams: toneMapperParams(mode, white, agxContrast),
    exposure,
    white: resolvedWhite(mode, white),
  };
}

/** `params.flags` for `settings`, which the pass folds as a literal (`tone_mapper.cpp:126-171`). */
export function toneMapFlags(settings: ToneMapSettings): number {
  return (
    (settings.adjustments ? TONEMAP_FLAG.USE_BCS : 0) |
    (settings.glow ? TONEMAP_FLAG.USE_GLOW : 0) |
    (settings.autoExposureScale === undefined ? 0 : TONEMAP_FLAG.USE_AUTO_EXPOSURE) |
    (settings.usesColorCorrection ? TONEMAP_FLAG.USE_COLOR_CORRECTION : 0) |
    (settings.usesFxaa ? TONEMAP_FLAG.USE_FXAA : 0) |
    (settings.usesDebanding ? TONEMAP_FLAG.USE_8_BIT_DEBANDING : 0) |
    (settings.convertsToSrgb ? TONEMAP_FLAG.CONVERT_TO_SRGB : 0)
  );
}

/** `params.glow_levels`. */
const glowLevelsOf = (settings: ToneMapSettings) => settings.glow?.levels ?? TONEMAP_DEFAULT_GLOW_LEVELS;

/**
 * A bit for each glow level the tone map samples, as its weight passes `tonemap.glsl:380`.
 * @perFrame
 */
export function toneMapWeighedGlowLevels(settings: ToneMapSettings): number {
  const levels = glowLevelsOf(settings);
  let weighed = 0;
  for (let level = 0; level < levels.length; level++)
    if (levels[level]! > GLOW_LEVEL_WEIGHT_EPSILON) weighed |= 1 << level;
  return weighed;
}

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
    'params.glow_levels': glowLevelsOf(settings),
    'params.exposure': settings.exposure,
    'params.white': settings.white,
    'params.auto_exposure_scale': autoExposureScale ?? 0.5,
    'params.luminance_multiplier': FORWARD_LUMINANCE_MULTIPLIER,
    'params.tonemapper_params': new THREE.Vector4(...settings.toneMapperParams),
  };
}
