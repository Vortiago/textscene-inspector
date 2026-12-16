// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { GLOW_LEVELS } from '../../godot/rendering/environment/glow.js';
import { TONEMAP_FLAG } from '../../godot/rendering/environment/toneMapping.js';
import { glowLevelName, toneMapDraw, toneMapVariantKey } from './toneMapDraw.js';

const PLAIN = {
  usesBicubicGlow: false,
  usesOneDimensionalLut: false,
  isOpaque: false,
  isEncodedOnWrite: false,
  flags: 0,
  toneMapper: 0,
  glowMode: 0,
  weighedGlowLevels: 0b10100,
};

describe('toneMapDraw', () => {
  it('builds tonemap.glsl with its push constants and its five samplers', () => {
    const draw = toneMapDraw(PLAIN);
    generatedMaterialProgram(draw.mesh.material);
    expect([...draw.uniforms.keys()]).toEqual(
      expect.arrayContaining(['params.glow_intensity', 'params.exposure'])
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

  it('folds the flags and the tone mapper as literals, so a pass compiles only the paths it takes', () => {
    const draw = toneMapDraw({ ...PLAIN, flags: 0b1010, toneMapper: 3 });
    const { fragment } = generatedMaterialProgram(draw.mesh.material);

    expect(draw.uniforms.has('params.flags')).toBe(false);
    expect(draw.uniforms.has('params.tonemapper')).toBe(false);
    expect(fragment).not.toContain(' & ');
    expect(fragment).toContain('1.6047500371932983'); // tonemap.glsl:136, the ACES output matrix
  });

  it('folds an unweighed glow level as zero, so a pass samples only the levels it weighs', () => {
    const draw = toneMapDraw({ ...PLAIN, flags: TONEMAP_FLAG.USE_GLOW, weighedGlowLevels: 0b100 });
    const { fragment } = generatedMaterialProgram(draw.mesh.material);

    expect(fragment.match(/\( 0\.0 > 0\.0000999/g)).toHaveLength(GLOW_LEVELS - 1);
  });

  it('reads a weighed glow level from its uniform, so a new weight compiles nothing', () => {
    const draw = toneMapDraw({ ...PLAIN, flags: TONEMAP_FLAG.USE_GLOW, weighedGlowLevels: 0b100 });
    expect(draw.uniforms.has('params.glow_levels')).toBe(true);
  });

  it('folds the glow mode as a literal', () => {
    expect(toneMapDraw({ ...PLAIN, glowMode: 3 }).uniforms.has('params.glow_mode')).toBe(false);
  });

  it('keys each variant apart, flags, tone mapper, glow mode and weighed levels included', () => {
    const keys = new Set([
      toneMapVariantKey(PLAIN),
      toneMapVariantKey({ ...PLAIN, isOpaque: true }),
      toneMapVariantKey({ ...PLAIN, flags: 1 }),
      toneMapVariantKey({ ...PLAIN, toneMapper: 1 }),
      toneMapVariantKey({ ...PLAIN, glowMode: 1 }),
      toneMapVariantKey({ ...PLAIN, weighedGlowLevels: 1 }),
    ]);
    expect(keys.size).toBe(6);
  });

  it("snaps uv_interp to its texel's centre, so FXAA's ties break as Godot's (tonemap.glsl:585)", () => {
    const { fragment } = generatedMaterialProgram(
      toneMapDraw({ ...PLAIN, flags: TONEMAP_FLAG.USE_FXAA }).mesh.material
    );
    expect(fragment).toMatch(/floor\(/);
    expect(fragment).toContain('textureSize(');
  });

  it("counts the dither's rows from the frame's own height, as a replayed draw leaves three's stale", () => {
    const { fragment } = generatedMaterialProgram(
      toneMapDraw({ ...PLAIN, flags: TONEMAP_FLAG.USE_8_BIT_DEBANDING }).mesh.material
    );
    expect(fragment.match(/textureSize\(/g)!.length).toBeGreaterThan(1);
  });

  it('reads no screen uniform, which a replayed draw leaves stale', () => {
    const { fragment } = generatedMaterialProgram(toneMapDraw(PLAIN).mesh.material);
    expect(fragment).not.toMatch(/gl_FragCoord|nodeU\w*viewport/i);
  });

  it("names its pass by its template, for the profiler's draw table", () => {
    expect(toneMapDraw(PLAIN).mesh.name).toBe('effects/tonemap.glsl');
  });

  it("samples Godot's top row of a 2D colour correction in each channel", () => {
    const lut = toneMapDraw({
      ...PLAIN,
      usesOneDimensionalLut: true,
      flags: TONEMAP_FLAG.USE_BCS | TONEMAP_FLAG.USE_COLOR_CORRECTION,
    });
    const { fragment } = generatedMaterialProgram(lut.mesh.material);
    expect(fragment.match(/vec2\( \w+\.[xyz], 0\.0 \);\s*if \( true \)/g)).toHaveLength(3);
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
