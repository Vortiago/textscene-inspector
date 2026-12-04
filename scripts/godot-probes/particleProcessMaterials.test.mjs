import { describe, expect, it } from 'vitest';
import { TEXTURE_PROPERTIES } from '../../packages/textscene-core/src/shaders/particles/particleProcessMaterialSamplers';
import { TEXTURE_PROPERTIES as PROBED_TEXTURE_PROPERTIES } from './particleProcessMaterials.mjs';

describe('particleProcessMaterials probe', () => {
  it('probes every texture property the key reads, bar the emission colour', () => {
    const probed = new Set(PROBED_TEXTURE_PROPERTIES.map(([property]) => property));

    expect(probed).toEqual(new Set(TEXTURE_PROPERTIES.filter((name) => name !== 'emission_color_texture')));
  });
});
