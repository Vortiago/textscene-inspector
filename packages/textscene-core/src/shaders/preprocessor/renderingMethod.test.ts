import { describe, expect, it } from 'vitest';
import { drawsVolumetricFog } from './renderingMethod';

describe('drawsVolumetricFog', () => {
  it.each([
    ['forward_plus', true],
    ['mobile', false],
    ['gl_compatibility', false],
  ] as const)('of %s is %s', (renderer, expected) => {
    expect(drawsVolumetricFog(renderer)).toBe(expected);
  });
});
