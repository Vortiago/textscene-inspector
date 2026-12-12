import type * as THREE from 'three';
import { bakedCurveSampler } from '../../curves/curve/bakedSample';
import type { Curve } from '../../curves/curve/types';
import { colourDataTexture } from '../colourDataTexture';
import { CurveTextureMode } from '../../../godot/scene/curveTexture';
import type { CurveTexture, CurveTriple } from './types';

const CHANNELS = 4;

/** `CurveTexture::_update` (`curve_texture.cpp:92`): an RF or RGBF row, alpha 1 as an RF read gives. */
export function rasterizeCurveTexture({ width, mode }: CurveTexture, curve: Curve | null): THREE.DataTexture {
  const texels = rowOf(width);
  const channels = mode === CurveTextureMode.RGB ? 3 : 1;
  fillChannels(
    texels,
    width,
    curve,
    Array.from({ length: channels }, (_, channel) => channel)
  );
  return colourDataTexture(texels, width, 1, mode === CurveTextureMode.RGB ? 'RGBFloat' : 'RFloat');
}

/** `CurveXYZTexture::_update` (`curve_texture.cpp:278`): each curve in its own channel of an RGBF row. */
export function rasterizeCurveXYZTexture(width: number, curves: CurveTriple): THREE.DataTexture {
  const texels = rowOf(width);
  curves.forEach((curve, channel) => fillChannels(texels, width, curve, [channel]));
  return colourDataTexture(texels, width, 1, 'RGBFloat');
}

function rowOf(width: number): Float32Array {
  const texels = new Float32Array(width * CHANNELS);
  for (let x = 0; x < width; x++) texels[x * CHANNELS + 3] = 1;
  return texels;
}

// A missing curve leaves its channels at zero.
function fillChannels(
  texels: Float32Array,
  width: number,
  curve: Curve | null,
  channels: readonly number[]
): void {
  if (!curve) return;
  const sample = bakedCurveSampler(curve);
  for (let x = 0; x < width; x++) {
    const value = sample(Math.fround(x / width));
    for (const channel of channels) texels[x * CHANNELS + channel] = value;
  }
}
