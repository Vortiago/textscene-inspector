import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { ComputeDispatch, ComputeImage } from '../dispatchTypes.js';
import { deviceReason } from './deviceReason.js';

const ALL = ['EXT_color_buffer_float', 'OES_texture_float_linear'];

const rendererWith = (extensions: readonly string[], maxTextureSize = 4096) =>
  ({
    extensions: { has: (name: string) => extensions.includes(name) },
    capabilities: { maxTextureSize },
  }) as unknown as THREE.WebGLRenderer;

const imageOf = (width: number, sampler?: ComputeImage['sampler']): ComputeImage => ({
  width,
  height: 1,
  format: 'DATA_FORMAT_R32_SFLOAT',
  bytes: new ArrayBuffer(width * 4),
  ...(sampler && { sampler }),
});

const dispatchOf = (image: ComputeImage): ComputeDispatch => ({
  groups: [1, 1, 1],
  bindings: [{ set: 0, binding: 0, image }],
});

describe('deviceReason', () => {
  it('refuses a GPU that draws no float colour, as every stored image is a float target', () => {
    expect(deviceReason(rendererWith(['OES_texture_float_linear']), dispatchOf(imageOf(4)))).toBe(
      'this GPU draws no float colour (EXT_color_buffer_float)'
    );
  });

  it('refuses a bound image wider than the GPU texture size', () => {
    expect(deviceReason(rendererWith(ALL, 16), dispatchOf(imageOf(32)))).toBe(
      'a bound image of 32 x 1 texels passes this GPU texture size of 16'
    );
  });

  it('refuses a linear read on a GPU that filters no float texture', () => {
    const image = imageOf(4, { filter: 'linear', repeat: 'clamp' });
    expect(deviceReason(rendererWith(['EXT_color_buffer_float']), dispatchOf(image))).toBe(
      'this GPU filters no float texture (OES_texture_float_linear)'
    );
  });

  it('gives no reason for a nearest read on a GPU that filters no float texture', () => {
    const image = imageOf(4, { filter: 'nearest', repeat: 'clamp' });
    expect(deviceReason(rendererWith(['EXT_color_buffer_float']), dispatchOf(image))).toBeUndefined();
  });

  it('gives no reason against a GPU that draws, holds and filters the dispatch', () => {
    expect(deviceReason(rendererWith(ALL), dispatchOf(imageOf(4)))).toBeUndefined();
  });
});
