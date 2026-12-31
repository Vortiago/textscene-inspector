import { describe, expect, it } from 'vitest';
import { drawsVolumetricFog } from './volumetricFogSupport';

describe('drawsVolumetricFog', () => {
  it.each([
    ['forward_plus', true],
    ['mobile', false],
    ['gl_compatibility', false],
  ] as const)('draws volumetric fog for %s: %s', (renderer, expected) => {
    expect(drawsVolumetricFog(renderer)).toBe(expected);
  });
});
