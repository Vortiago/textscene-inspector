/**
 * The noise and the colour ramp a NoiseTexture2D or NoiseTexture3D names, read to the values its
 * build takes, so a worker job needs nothing but them. Each is a reference from any origin.
 */

import { isNilLiteral } from '../../godot/variant/variantParser';
import type { Follow } from '../reading';
import { FAST_NOISE_LITE } from '../noise/fastnoiselite/decode';
import type { FastNoiseLiteData } from '../noise/fastnoiselite/types';
import { GRADIENT } from './gradienttexture2d/decode';
import type { Gradient } from './gradienttexture2d/types';

export interface NoiseSources {
  readonly noise: FastNoiseLiteData;
  readonly colorRamp: Gradient | null;
}

/** The `noise` and `color_ramp` references of a noise texture. */
interface NoiseReferences {
  readonly noise: string | null;
  readonly colorRamp: string | null;
}

/** The `noise` and `color_ramp` references of a NoiseTexture2D or NoiseTexture3D's properties. */
export function noiseRefsOf(properties: Readonly<Record<string, string>>): NoiseReferences {
  return { noise: properties.noise ?? null, colorRamp: properties.color_ramp ?? null };
}

export interface EmptyNoiseTexture<T> {
  readonly form: 'emptyNoise';
  readonly texture: T;
}

export function readNoiseTexture<T extends NoiseReferences>(texture: T, follow: Follow) {
  // Both are read before either answer counts, so a ramp still loading holds the texture back.
  const noise = follow.read(FAST_NOISE_LITE, texture.noise ?? undefined);
  const colorRamp = follow.read(GRADIENT, texture.colorRamp ?? undefined);
  // noise_texture_2d.cpp:159-161,386-391, noise_texture_3d.cpp:146-148,346-351
  if (texture.noise === null || isNilLiteral(texture.noise)) {
    if (colorRamp.status === 'unavailable' || colorRamp.status === 'pending') return null;
    return { form: 'emptyNoise', texture } as const;
  }
  if (!noise.value) return null;
  return { form: 'noise', texture, sources: { noise: noise.value, colorRamp: colorRamp.value } } as const;
}
