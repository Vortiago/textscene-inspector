import { describe, expect, it } from 'vitest';
import { GlowBlendMode, TONEMAP_DEFAULT_GLOW_LEVELS } from '../../godot/rendering/environment/glow.js';
import { TONEMAP_FLAG } from '../../godot/rendering/environment/toneMapping.js';
import {
  toneMapFlags,
  toneMapGlowMode,
  toneMapParams,
  toneMapWeighedGlowLevels,
  type ToneMapSettings,
} from './toneMapParams.js';

const PLAIN: ToneMapSettings = {
  toneMapper: 0,
  toneMapperParams: [0, 0, 0, 0],
  exposure: 1,
  white: 1,
  usesColorCorrection: false,
  usesFxaa: false,
  usesDebanding: false,
  textureSize: [64, 32],
  convertsToSrgb: false,
};

const GLOW = {
  mode: GlowBlendMode.ADDITIVE,
  intensity: 0.8,
  mapStrength: 0,
  levels: [0, 0.00005, 1, 0, 0.5, 0, 0],
  textureSize: [32, 16] as const,
};

describe('toneMapFlags', () => {
  it('sets a flag for each feature the settings hold', () => {
    const flags = toneMapFlags({ ...PLAIN, glow: GLOW, autoExposureScale: 0.4, usesFxaa: true });
    expect(flags).toBe(TONEMAP_FLAG.USE_GLOW | TONEMAP_FLAG.USE_AUTO_EXPOSURE | TONEMAP_FLAG.USE_FXAA);
  });

  it('sets none for plain settings (edge case)', () => {
    expect(toneMapFlags(PLAIN)).toBe(0);
  });
});

describe('toneMapWeighedGlowLevels', () => {
  it('marks only the levels whose weight passes tonemap.glsl:380', () => {
    expect(toneMapWeighedGlowLevels({ ...PLAIN, glow: GLOW })).toBe(0b10100);
  });

  it("reads Godot's default levels without a glow (edge case)", () => {
    const defaults = TONEMAP_DEFAULT_GLOW_LEVELS.reduce(
      (bits, weight, level) => (weight > 0 ? bits | (1 << level) : bits),
      0
    );
    expect(toneMapWeighedGlowLevels(PLAIN)).toBe(defaults);
  });
});

describe('toneMapGlowMode', () => {
  it("reads the glow's blend mode, and screen without a glow", () => {
    expect([toneMapGlowMode({ ...PLAIN, glow: GLOW }), toneMapGlowMode(PLAIN)]).toEqual([
      GlowBlendMode.ADDITIVE,
      GlowBlendMode.SCREEN,
    ]);
  });
});

describe('toneMapParams', () => {
  it("fills the pixel size from the frame and the glow's own size", () => {
    const params = toneMapParams({ ...PLAIN, glow: GLOW });
    expect([params['params.pixel_size'], params['params.glow_texture_size']]).toEqual([
      expect.objectContaining({ x: 1 / 64, y: 1 / 32 }),
      expect.objectContaining({ x: 32, y: 16 }),
    ]);
  });

  it("keeps Godot's neutral adjustments and auto exposure scale while they are off (edge case)", () => {
    const params = toneMapParams(PLAIN);
    expect([params['params.bcs'], params['params.auto_exposure_scale']]).toEqual([
      expect.objectContaining({ x: 1, y: 1, z: 1 }),
      0.5,
    ]);
  });
});
