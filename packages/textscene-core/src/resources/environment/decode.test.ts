/**
 * Environment parser tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { decodeEnvironment } from './decode';
import { BackgroundMode } from '../../godot/scene/environment';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

describe('decodeEnvironment', () => {
  it('should parse default environment with all defaults', () => {
    const result = decodeEnvironment({});

    expect(result.background_mode).toBe(BackgroundMode.BG_CLEAR_COLOR);
    expect(result.background_color).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(result.background_energy_multiplier).toBe(1.0);
    expect(result.volumetric_fog_enabled).toBe(false);
    expect(result.volumetric_fog_density).toBe(0.05);
    expect(result.volumetric_fog_albedo).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(result.volumetric_fog_emission).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(result.adjustment_enabled).toBe(false);
    expect(result.adjustment_brightness).toBe(1.0);
    expect(result.adjustment_contrast).toBe(1.0);
    expect(result.adjustment_saturation).toBe(1.0);
  });

  it('should parse BG_COLOR mode with custom color', () => {
    const result = decodeEnvironment({
      background_mode: '1',
      background_color: 'Color(0.15, 0.12, 0.1, 1)',
    });

    expect(result.background_mode).toBe(BackgroundMode.BG_COLOR);
    expect(result.background_color).toEqual({ r: 0.15, g: 0.12, b: 0.1, a: 1 });
  });

  it('should parse BG_SKY mode', () => {
    const result = decodeEnvironment({
      background_mode: '2',
    });

    expect(result.background_mode).toBe(BackgroundMode.BG_SKY);
  });

  it('should parse volumetric fog settings', () => {
    const result = decodeEnvironment({
      volumetric_fog_enabled: 'true',
      volumetric_fog_density: '0.001',
      volumetric_fog_albedo: 'Color(0.8, 0.8, 0.9, 1)',
      volumetric_fog_emission: 'Color(0.1, 0.05, 0, 1)',
    });

    expect(result.volumetric_fog_enabled).toBe(true);
    expect(result.volumetric_fog_density).toBe(0.001);
    expect(result.volumetric_fog_albedo).toEqual({ r: 0.8, g: 0.8, b: 0.9, a: 1 });
    expect(result.volumetric_fog_emission).toEqual({ r: 0.1, g: 0.05, b: 0, a: 1 });
  });

  it("carries Godot's defaults for the volumetric fog medium and its pass", () => {
    const result = decodeEnvironment({});

    expect(result.volumetric_fog_emission_energy).toBe(1.0);
    expect(result.volumetric_fog_anisotropy).toBe(0.2);
    expect(result.volumetric_fog_length).toBe(64.0);
    expect(result.volumetric_fog_detail_spread).toBe(2.0);
    expect(result.volumetric_fog_ambient_inject).toBe(0.0);
    expect(result.volumetric_fog_sky_affect).toBe(1.0);
    expect(result.volumetric_fog_temporal_reprojection_enabled).toBe(true);
  });

  it('parses the volumetric fog medium and pass properties', () => {
    const result = decodeEnvironment({
      volumetric_fog_emission_energy: '3.5',
      volumetric_fog_anisotropy: '-0.4',
      volumetric_fog_length: '120',
      volumetric_fog_detail_spread: '4',
      volumetric_fog_ambient_inject: '0.5',
      volumetric_fog_sky_affect: '0.25',
      volumetric_fog_temporal_reprojection_enabled: 'false',
    });

    expect(result.volumetric_fog_emission_energy).toBe(3.5);
    expect(result.volumetric_fog_anisotropy).toBe(-0.4);
    expect(result.volumetric_fog_length).toBe(120);
    expect(result.volumetric_fog_detail_spread).toBe(4);
    expect(result.volumetric_fog_ambient_inject).toBe(0.5);
    expect(result.volumetric_fog_sky_affect).toBe(0.25);
    expect(result.volumetric_fog_temporal_reprojection_enabled).toBe(false);
  });

  it('clamps volumetric_fog_detail_spread into 0.5-6, as its setter does', () => {
    expect(decodeEnvironment({ volumetric_fog_detail_spread: '9' }).volumetric_fog_detail_spread).toBe(6);
    expect(decodeEnvironment({ volumetric_fog_detail_spread: '0.1' }).volumetric_fog_detail_spread).toBe(0.5);
  });

  it("carries Godot's defaults for the depth fog", () => {
    const result = decodeEnvironment({});
    expect(result.fog_mode).toBe(0);
    expect(result.fog_light_energy).toBe(1);
    expect(result.fog_sun_scatter).toBe(0);
    expect(result.fog_density).toBe(0.01);
    expect(result.fog_aerial_perspective).toBe(0);
    expect(result.fog_sky_affect).toBe(1);
    expect(result.fog_height).toBe(0);
    expect(result.fog_height_density).toBe(0);
    expect(result.fog_depth_curve).toBe(1);
    expect(result.fog_depth_begin).toBe(10);
    expect(result.fog_depth_end).toBe(100);
  });

  it('parses the depth fog properties', () => {
    const result = decodeEnvironment({
      fog_enabled: 'true',
      fog_mode: '1',
      fog_light_energy: '2',
      fog_sun_scatter: '0.5',
      fog_density: '0.8',
      fog_aerial_perspective: '0.25',
      fog_sky_affect: '0.4',
      fog_height: '3',
      fog_height_density: '-0.2',
      fog_depth_curve: '2',
      fog_depth_begin: '5',
      fog_depth_end: '40',
    });
    expect(result).toMatchObject({
      fog_enabled: true,
      fog_mode: 1,
      fog_light_energy: 2,
      fog_sun_scatter: 0.5,
      fog_density: 0.8,
      fog_aerial_perspective: 0.25,
      fog_sky_affect: 0.4,
      fog_height: 3,
      fog_height_density: -0.2,
      fog_depth_curve: 2,
      fog_depth_begin: 5,
      fog_depth_end: 40,
    });
  });

  it('defaults a depth fog with no stored density to 1, as set_fog_mode leaves it', () => {
    expect(decodeEnvironment({ fog_mode: '1' }).fog_density).toBe(1);
  });

  it('keeps the depth fog begin at or before its end, as the setters do', () => {
    const result = decodeEnvironment({ fog_depth_begin: '150' });
    expect(result.fog_depth_begin).toBe(150);
    expect(result.fog_depth_end).toBe(150);
  });

  it('parses sky_rotation, which defaults to none', () => {
    expect(decodeEnvironment({}).sky_rotation).toEqual({ x: 0, y: 0, z: 0 });
    expect(decodeEnvironment({ sky_rotation: 'Vector3(0.1, 0.2, 0.3)' }).sky_rotation).toEqual({
      x: 0.1,
      y: 0.2,
      z: 0.3,
    });
  });

  it('parses the temporal reprojection amount, which defaults to 0.9', () => {
    expect(decodeEnvironment({}).volumetric_fog_temporal_reprojection_amount).toBe(0.9);
    expect(
      decodeEnvironment({ volumetric_fog_temporal_reprojection_amount: '0.6' })
        .volumetric_fog_temporal_reprojection_amount
    ).toBe(0.6);
  });

  it('should parse adjustment settings', () => {
    const result = decodeEnvironment({
      adjustment_enabled: 'true',
      adjustment_brightness: '1.05',
      adjustment_contrast: '1.1',
      adjustment_saturation: '1.2',
    });

    expect(result.adjustment_enabled).toBe(true);
    expect(result.adjustment_brightness).toBe(1.05);
    expect(result.adjustment_contrast).toBe(1.1);
    expect(result.adjustment_saturation).toBe(1.2);
  });

  it('reads the canvas max layer, 0 by default as Godot 4.6.3 holds it', () => {
    expect(decodeEnvironment({}).background_canvas_max_layer).toBe(0);
    expect(decodeEnvironment({ background_canvas_max_layer: '-4' }).background_canvas_max_layer).toBe(-4);
  });

  it('should parse background energy multiplier', () => {
    const result = decodeEnvironment({
      background_mode: '1',
      background_color: 'Color(0.5, 0.5, 0.5, 1)',
      background_energy_multiplier: '1.5',
    });

    expect(result.background_mode).toBe(BackgroundMode.BG_COLOR);
    expect(result.background_energy_multiplier).toBe(1.5);
  });

  it('should handle all background modes', () => {
    for (let mode = 0; mode <= 5; mode++) {
      const result = decodeEnvironment({
        background_mode: String(mode),
      });
      expect(result.background_mode).toBe(mode);
    }
  });

  it('should default tonemap and sky when absent', () => {
    const result = decodeEnvironment({});

    expect(result.tonemap_mode).toBe(0);
    expect(result.tonemap_white).toBe(1.0);
    expect(result.tonemap_exposure).toBe(1.0);
    expect(result.sky).toBeUndefined();
  });

  it('should parse the witnessed BG_SKY + tonemap form (no silent drop)', () => {
    const result = decodeEnvironment({
      background_mode: '2',
      sky: 'SubResource("Sky_lexvt")',
      tonemap_mode: '2',
      tonemap_white: '6.0',
      tonemap_exposure: '1.3',
    });

    expect(result.background_mode).toBe(BackgroundMode.BG_SKY);
    expect(result.sky).toBe('SubResource("Sky_lexvt")');
    expect(result.tonemap_mode).toBe(2);
    expect(result.tonemap_white).toBe(6.0);
    expect(result.tonemap_exposure).toBe(1.3);
  });

  it('honours authored values for scalars', () => {
    const r = decodeEnvironment({
      background_energy_multiplier: '2.5',
      tonemap_white: '3',
      fog_density: '0.2',
      background_mode: '2',
      tonemap_mode: '3',
    });
    expect(r.background_energy_multiplier).toBe(2.5);
    expect(r.tonemap_white).toBe(3);
    expect(r.fog_density).toBe(0.2);
    expect(r.background_mode).toBe(2);
    expect(r.tonemap_mode).toBe(3);
  });

  it('float scalars fall back to their default on garbage (never NaN) and warn', () => {
    const r = decodeEnvironment({
      background_energy_multiplier: 'garbage',
      fog_density: 'garbage',
      ambient_light_energy: 'garbage',
      adjustment_saturation: 'garbage',
    });
    expect(r.background_energy_multiplier).toBe(1.0);
    expect(r.fog_density).toBe(0.01);
    expect(r.ambient_light_energy).toBe(1.0);
    expect(r.adjustment_saturation).toBe(1.0);
    expect(Number.isNaN(r.background_energy_multiplier)).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
  });

  it('int scalars fall back to their default on garbage (never NaN)', () => {
    const r = decodeEnvironment({
      background_mode: 'garbage',
      tonemap_mode: 'garbage',
      fog_mode: 'garbage',
    });
    expect(r.background_mode).toBe(0);
    expect(r.tonemap_mode).toBe(0);
    expect(r.fog_mode).toBe(0);
    expect(Number.isNaN(r.tonemap_mode)).toBe(false);
  });

  it('honours a valid color', () => {
    const r = decodeEnvironment({ background_color: 'Color(1, 0, 0, 1)' });
    expect(r.background_color).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });

  it('a present-but-malformed color falls back to field default (no throw)', () => {
    expect(() => decodeEnvironment({ background_color: 'Color(oops)' })).not.toThrow();
    const r = decodeEnvironment({ background_color: 'Color(oops)', ambient_light_color: 'nope' });
    expect(r.background_color).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    expect(r.ambient_light_color).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  it('preserves each color field its own (non-black) default when malformed', () => {
    const r = decodeEnvironment({ fog_light_color: 'garbage' });
    expect(r.fog_light_color).toEqual({ r: 0.518, g: 0.553, b: 0.608, a: 1 });
  });
});

describe('decodeEnvironment — the glow map', () => {
  it('keeps the glow_map reference for the render layer to resolve', () => {
    const result = decodeEnvironment({ glow_map: 'SubResource("Gradient_1")' });
    expect(result.glow_map).toBe('SubResource("Gradient_1")');
  });

  it('has no glow map when the property is absent', () => {
    expect(decodeEnvironment({}).glow_map).toBeUndefined();
  });

  it("takes Godot's default glow_map_strength of 0.8 when none is stored (edge case)", () => {
    expect(decodeEnvironment({}).glow_map_strength).toBeCloseTo(0.8, 6);
  });
});

describe('decodeEnvironment — AgX carries its own white', () => {
  it('defaults tonemap_agx_white to Blender’s 16.29, not tonemap_white’s 1.0', () => {
    // `Environment::tonemap_agx_white = 16.29`: an order of magnitude above the
    // other white, and AgX is the only curve that reads it.
    const r = decodeEnvironment({});
    expect(r.tonemap_agx_white).toBeCloseTo(16.29, 6);
    expect(r.tonemap_white).toBe(1);
  });

  it('reads an authored tonemap_agx_white', () => {
    expect(decodeEnvironment({ tonemap_agx_white: '6.5' }).tonemap_agx_white).toBeCloseTo(6.5, 6);
  });

  it('falls back to the default on garbage rather than storing NaN (error path)', () => {
    const r = decodeEnvironment({ tonemap_agx_white: 'bright' });
    expect(r.tonemap_agx_white).toBeCloseTo(16.29, 6);
  });
});

describe('decodeEnvironment — screen-space reflections', () => {
  it("carries Godot's SSR defaults: off, 64 steps, fade in 0.15, fade out 2, tolerance 0.5", () => {
    const r = decodeEnvironment({});
    expect(r.ssr_enabled).toBe(false);
    expect(r.ssr_max_steps).toBe(64);
    expect(r.ssr_fade_in).toBe(0.15);
    expect(r.ssr_fade_out).toBe(2);
    expect(r.ssr_depth_tolerance).toBe(0.5);
  });

  it('reads the authored SSR properties', () => {
    const r = decodeEnvironment({
      ssr_enabled: 'true',
      ssr_max_steps: '256',
      ssr_fade_in: '0.5',
      ssr_fade_out: '4.0',
      ssr_depth_tolerance: '0.05',
    });
    expect(r.ssr_enabled).toBe(true);
    expect(r.ssr_max_steps).toBe(256);
    expect(r.ssr_fade_in).toBe(0.5);
    expect(r.ssr_fade_out).toBe(4);
    expect(r.ssr_depth_tolerance).toBe(0.05);
  });

  it('falls back to the defaults on malformed SSR literals, never NaN (error path)', () => {
    const r = decodeEnvironment({ ssr_max_steps: 'many', ssr_fade_in: 'x', ssr_depth_tolerance: 'y' });
    expect(r.ssr_max_steps).toBe(64);
    expect(r.ssr_fade_in).toBe(0.15);
    expect(r.ssr_depth_tolerance).toBe(0.5);
  });

  it('clamps a negative ssr_fade_in and ssr_fade_out to 0, as their setters do (edge case)', () => {
    const r = decodeEnvironment({ ssr_fade_in: '-1.0', ssr_fade_out: '-2.0' });
    expect(r.ssr_fade_in).toBe(0);
    expect(r.ssr_fade_out).toBe(0);
  });
});

describe('decodeEnvironment — screen-space ambient occlusion', () => {
  it("carries Godot's SSAO defaults (environment.h:131-139)", () => {
    const r = decodeEnvironment({});
    expect(r.ssao_enabled).toBe(false);
    expect(r.ssao_radius).toBe(1);
    expect(r.ssao_intensity).toBe(2);
    expect(r.ssao_power).toBe(1.5);
    expect(r.ssao_detail).toBe(0.5);
    expect(r.ssao_horizon).toBe(0.06);
    expect(r.ssao_sharpness).toBe(0.98);
    expect(r.ssao_light_affect).toBe(0);
    expect(r.ssao_ao_channel_affect).toBe(0);
  });

  it('reads the authored SSAO properties', () => {
    const r = decodeEnvironment({
      ssao_enabled: 'true',
      ssao_radius: '4.0',
      ssao_intensity: '3.5',
      ssao_power: '3.0',
      ssao_detail: '0.0',
      ssao_horizon: '0.5',
      ssao_sharpness: '0.25',
      ssao_light_affect: '1.0',
      ssao_ao_channel_affect: '0.75',
    });
    expect(r.ssao_enabled).toBe(true);
    expect(r.ssao_radius).toBe(4);
    expect(r.ssao_intensity).toBe(3.5);
    expect(r.ssao_power).toBe(3);
    expect(r.ssao_detail).toBe(0);
    expect(r.ssao_horizon).toBe(0.5);
    expect(r.ssao_sharpness).toBe(0.25);
    expect(r.ssao_light_affect).toBe(1);
    expect(r.ssao_ao_channel_affect).toBe(0.75);
  });

  it('falls back to the defaults on malformed SSAO literals, never NaN (error path)', () => {
    const r = decodeEnvironment({
      ssao_radius: 'wide',
      ssao_intensity: 'x',
      ssao_power: 'y',
      ssao_detail: 'z',
      ssao_horizon: '?',
      ssao_sharpness: '-',
      ssao_light_affect: 'a',
      ssao_ao_channel_affect: 'b',
    });
    expect(r.ssao_radius).toBe(1);
    expect(r.ssao_intensity).toBe(2);
    expect(r.ssao_power).toBe(1.5);
    expect(r.ssao_detail).toBe(0.5);
    expect(r.ssao_horizon).toBe(0.06);
    expect(r.ssao_sharpness).toBe(0.98);
    expect(r.ssao_light_affect).toBe(0);
    expect(r.ssao_ao_channel_affect).toBe(0);
  });

  it('keeps a value past the inspector hint, as every SSAO setter assigns it bare (edge case)', () => {
    // `environment.cpp:324-390`: no setter clamps.
    const r = decodeEnvironment({ ssao_radius: '32.0', ssao_intensity: '-1.0' });
    expect(r.ssao_radius).toBe(32);
    expect(r.ssao_intensity).toBe(-1);
  });
});
