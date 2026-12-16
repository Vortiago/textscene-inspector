import { describe, expect, it } from 'vitest';
import { BoundImage, formatOfName } from './images.js';
import { sampled } from './sampling.js';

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
});
