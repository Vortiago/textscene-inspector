// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { GLOW_LEVELS } from '../../godot/rendering/environment/glow.js';
import { glowLevelName, toneMapDraw } from './toneMapDraw.js';

const PLAIN = {
  usesBicubicGlow: false,
  usesOneDimensionalLut: false,
  isOpaque: false,
  isFrameTopFirst: false,
  isEncodedOnWrite: false,
};

describe('toneMapDraw', () => {
  it('builds tonemap.glsl with its push constants and its five samplers', () => {
    const draw = toneMapDraw(PLAIN);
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
    const draw = toneMapDraw({ ...PLAIN, usesBicubicGlow });
    const glowLevels = Array.from({ length: GLOW_LEVELS }, (_, level) =>
      draw.textures.get(glowLevelName(level))
    );
    const { fragment } = generatedMaterialProgram(draw.mesh.material);

    expect(new Set(glowLevels.map((node) => node?.uuid)).size).toBe(GLOW_LEVELS);
    expect(fragment.match(/textureLod\([^,]+,[^,]+, (?!0\.0 \))[^)]*\)/g)).toBeNull();
  });

  it("names its pass by its template, for the profiler's draw table", () => {
    expect(toneMapDraw(PLAIN).mesh.name).toBe('effects/tonemap.glsl');
  });

  it('reads the colour correction as a 2D texture under USE_1D_LUT', () => {
    const lut = toneMapDraw({ ...PLAIN, usesOneDimensionalLut: true });
    const volume = toneMapDraw(PLAIN);
    expect(
      (lut.textures.get('source_color_correction')!.value as THREE.Texture & { isData3DTexture?: boolean })
        .isData3DTexture
    ).not.toBe(true);
    expect(
      (volume.textures.get('source_color_correction')!.value as THREE.Texture & { isData3DTexture?: boolean })
        .isData3DTexture
    ).toBe(true);
  });

  it('decodes its sRGB output for a target that encodes on write, so the stored byte is the sRGB value', () => {
    const encoded = toneMapDraw({ ...PLAIN, isEncodedOnWrite: true });
    const plain = toneMapDraw(PLAIN);
    expect(generatedMaterialProgram(encoded.mesh.material).fragment).toContain('0.0773993808');
    expect(generatedMaterialProgram(plain.mesh.material).fragment).not.toContain('0.0773993808');
  });
});
