// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { GLOW_LEVELS, glowLevelName, toneMapDraw } from './toneMapDraw.js';

describe('toneMapDraw', () => {
  it('builds tonemap.glsl with its push constants and its five samplers', () => {
    const draw = toneMapDraw({
      usesBicubicGlow: false,
      usesOneDimensionalLut: false,
      isOpaque: false,
      isFrameTopFirst: false,
    });
    generatedMaterialProgram(draw.mesh.material);
    expect([...draw.uniforms.keys()]).toEqual(
      expect.arrayContaining(['params.flags', 'params.tonemapper', 'params.glow_levels', 'params.exposure'])
    );
    expect([...draw.textures.keys()]).toEqual(
      expect.arrayContaining([
        'glow_map',
        'source_auto_exposure',
        'source_color',
        'source_color_correction',
        'source_glow',
      ])
    );
  });

  it.each([false, true])('reads each glow level from its own texture, bicubic %s', (usesBicubicGlow) => {
    const draw = toneMapDraw({
      usesBicubicGlow,
      usesOneDimensionalLut: false,
      isOpaque: false,
      isFrameTopFirst: false,
    });
    const glowLevels = Array.from({ length: GLOW_LEVELS }, (_, level) =>
      draw.textures.get(glowLevelName(level))
    );
    const { fragment } = generatedMaterialProgram(draw.mesh.material);

    expect(new Set(glowLevels.map((node) => node?.uuid)).size).toBe(GLOW_LEVELS);
    expect(fragment.match(/textureLod\([^,]+,[^,]+, (?!0\.0 \))[^)]*\)/g)).toBeNull();
  });

  it('reads the colour correction as a 2D texture under USE_1D_LUT', () => {
    const lut = toneMapDraw({
      usesBicubicGlow: false,
      usesOneDimensionalLut: true,
      isOpaque: false,
      isFrameTopFirst: false,
    });
    const volume = toneMapDraw({
      usesBicubicGlow: false,
      usesOneDimensionalLut: false,
      isOpaque: false,
      isFrameTopFirst: false,
    });
    expect(
      (lut.textures.get('source_color_correction')!.value as THREE.Texture & { isData3DTexture?: boolean })
        .isData3DTexture
    ).not.toBe(true);
    expect(
      (volume.textures.get('source_color_correction')!.value as THREE.Texture & { isData3DTexture?: boolean })
        .isData3DTexture
    ).toBe(true);
  });
});
