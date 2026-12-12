import { describe, expect, it } from 'vitest';
import { environmentSettingsOf } from './testing/environmentSettings';
import { glowOn } from './testing/glowParams';
import { glowParamsFor, samplesGlowMap } from './godotGlow';
import { GlowBlendMode } from '../../godot/rendering/environment/glow.js';

/** `RS::MAX_GLOW_LEVELS` (`rendering_server.h:107`). */
const GLOW_LEVEL_COUNT = 7;

describe('glowParamsFor', () => {
  it('is null when the environment has no glow', () => {
    expect(glowParamsFor(environmentSettingsOf({}))).toBeNull();
  });

  it('carries Godot 4.6 Environment defaults', () => {
    const params = glowOn();
    // `Environment`'s own constructor values: the editor preview environment
    // only flips `glow_enabled`, so every previewed scene gets these.
    expect(params.levels).toEqual([0.0, 0.8, 0.4, 0.1, 0.0, 0.0, 0.0]);
    expect(params.intensity).toBeCloseTo(0.3, 6);
    expect(params.strength).toBeCloseTo(1.0, 6);
    expect(params.bloom).toBe(0);
    expect(params.blendMode).toBe(GlowBlendMode.SCREEN);
    expect(params.hdrThreshold).toBeCloseTo(1.0, 6);
    expect(params.hdrScale).toBeCloseTo(2.0, 6);
    expect(params.luminanceCap).toBeCloseTo(12.0, 6);
  });

  it('draws no glow with every weight at 0.01 or less, as renderer_scene_render_rd.cpp:587 draws no level', () => {
    const light: Record<string, string> = {};
    for (let level = 1; level <= GLOW_LEVEL_COUNT; level++) light[`glow_levels/${level}`] = '0.01';
    expect(glowParamsFor(environmentSettingsOf({ glow_enabled: 'true', ...light }))).toBeNull();
  });

  it('is null when every weight is zero, whatever else is set', () => {
    const off: Record<string, string> = { glow_bloom: '1', glow_intensity: '4' };
    for (let level = 1; level <= GLOW_LEVEL_COUNT; level++) off[`glow_levels/${level}`] = '0';
    expect(glowParamsFor(environmentSettingsOf({ glow_enabled: 'true', ...off }))).toBeNull();
  });

  it('sum-normalises the level weights under glow_normalized', () => {
    const params = glowOn({ glow_normalized: 'true' });
    // Defaults sum to 1.3.
    expect(params.levels[1]).toBeCloseTo(0.8 / 1.3, 6);
    expect(params.levels[2]).toBeCloseTo(0.4 / 1.3, 6);
    expect(params.levels.reduce((total, weight) => total + weight, 0)).toBeCloseTo(1, 6);
  });

  it('takes glow_mix as the intensity under MIX, glow_intensity otherwise', () => {
    // Godot fills the same shader uniform from whichever the mode uses, so the
    // two are never both live.
    expect(glowOn({ glow_intensity: '0.7', glow_mix: '0.2' }).intensity).toBeCloseTo(0.7, 6);
    expect(
      glowOn({
        glow_blend_mode: String(GlowBlendMode.MIX),
        glow_intensity: '0.7',
        glow_mix: '0.2',
      }).intensity
    ).toBeCloseTo(0.2, 6);
  });

  it("passes each value through unclamped, as Godot's setters do (environment.cpp:663-703)", () => {
    const params = glowOn({
      glow_hdr_threshold: '-4',
      glow_bloom: '5',
      glow_strength: '-2',
      glow_hdr_luminance_cap: '-1',
    });
    expect(params.hdrThreshold).toBe(-4);
    expect(params.bloom).toBe(5);
    expect(params.strength).toBe(-2);
    expect(params.luminanceCap).toBe(-1);
  });
});

describe('glowParamsFor — the glow map', () => {
  it('carries the map and its strength when the environment sets one', () => {
    const params = glowOn({ glow_map: 'SubResource("Gradient_1")', glow_map_strength: '0.5' });
    expect(params.map).toBe('SubResource("Gradient_1")');
    expect(params.mapStrength).toBeCloseTo(0.5, 6);
  });

  it('zeroes the strength without a map, as Godot does for an invalid glow_map', () => {
    // `renderer_scene_render_rd.cpp:705-710`: no map sets `glow_map_strength` to 0.
    const params = glowOn({ glow_map_strength: '0.5' });
    expect(params.map).toBeUndefined();
    expect(params.mapStrength).toBe(0);
  });
});

describe('samplesGlowMap', () => {
  it("samples the map at Godot's default strength", () => {
    expect(samplesGlowMap(glowOn({ glow_map: 'SubResource("Gradient_1")' }))).toBe(true);
  });

  it('skips the map at a strength of 0.001 or less, as tonemap.glsl:885 does (edge case)', () => {
    const map = { glow_map: 'SubResource("Gradient_1")' };
    expect(samplesGlowMap(glowOn({ ...map, glow_map_strength: '0.001' }))).toBe(false);
    expect(samplesGlowMap(glowOn({ ...map, glow_map_strength: '0.0011' }))).toBe(true);
  });

  it('skips a strength with no map to scale', () => {
    expect(samplesGlowMap(glowOn({ glow_map_strength: '1' }))).toBe(false);
  });
});

describe('levels', () => {
  it('are the authored weights, with glow_strength deliberately NOT folded in', () => {
    // Godot multiplies by glow_strength once per pyramid pass, and on the first
    // pass that lands BEFORE the knee and the luminance cap. Folding it into the
    // weights would move it after both, so the passes apply it instead.
    expect(glowOn({ glow_strength: '2' }).levels).toEqual([0.0, 0.8, 0.4, 0.1, 0.0, 0.0, 0.0]);
  });
});
