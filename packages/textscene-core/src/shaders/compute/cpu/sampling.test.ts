import { describe, expect, it } from 'vitest';
import { BoundImage, formatOfName } from './images.js';
import { gathered, sampled } from './sampling.js';

/** A 1×1 image of two layers valued 10 and 20, read through `filter`. */
const twoLayers = (filter: 'nearest' | 'linear') =>
  new BoundImage(Float32Array.of(10, 20).buffer, formatOfName('DATA_FORMAT_R32_SFLOAT')!, 1, 1, 2, {
    filter,
    repeat: 'clamp',
  });

describe('a layered read of one axis', () => {
  it.each(['nearest', 'linear'] as const)('reads row 0 of the layer its last lane names, %s', (filter) => {
    expect(sampled(twoLayers(filter), [0.5, 1], true)[0]).toBe(20);
  });

  it('rounds a layer half way between two to the even one (Vulkan 1.3, 16.6.2)', () => {
    expect(sampled(twoLayers('nearest'), [0.5, 0.5], true)[0]).toBe(10);
  });
});

/** A 2 by 2 image of one layer: (0, 0) is 1, (1, 0) is 2, (0, 1) is 3 and (1, 1) is 4. */
const quad = (repeat: 'clamp' | 'repeat' | 'mirror') =>
  new BoundImage(Float32Array.of(1, 2, 3, 4).buffer, formatOfName('DATA_FORMAT_R32_SFLOAT')!, 2, 2, 1, {
    filter: 'linear',
    repeat,
  });

describe('gathered', () => {
  it('gives the four texels a linear read weighs, from the top left clockwise', () => {
    expect(gathered(quad('clamp'), [0.5, 0.5], false, 0)).toEqual([3, 4, 2, 1]);
  });

  it('wraps the texels past an edge by the repeat mode', () => {
    expect(gathered(quad('repeat'), [0, 0], false, 0)).toEqual([2, 1, 3, 4]);
    expect(gathered(quad('clamp'), [0, 0], false, 0)).toEqual([1, 1, 1, 1]);
    expect(gathered(quad('mirror'), [0, 0], false, 0)).toEqual([1, 1, 1, 1]);
  });

  it('reads the layer an array read names', () => {
    const layers = new BoundImage(
      Float32Array.of(10, 20).buffer,
      formatOfName('DATA_FORMAT_R32_SFLOAT')!,
      1,
      1,
      2,
      { filter: 'linear', repeat: 'clamp' }
    );
    expect(gathered(layers, [0.5, 0.5, 1], true, 0)).toEqual([20, 20, 20, 20]);
  });

  it('gives the filled alpha of a one-channel format for component 3', () => {
    expect(gathered(quad('clamp'), [0.5, 0.5], false, 3)).toEqual([1, 1, 1, 1]);
  });

  it('gives zeros for an image of no texels', () => {
    expect(gathered(quad('clamp').empty, [0.5, 0.5], false, 0)).toEqual([0, 0, 0, 0]);
  });
});
