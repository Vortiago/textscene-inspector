import { describe, expect, it } from 'vitest';
import { decodeSky } from '../../resources/sky/decode';
import { skyMaterialText } from '../../resources/sky/skyMaterialText';
import { DEFAULT_CLEAR_COLOR } from '../../godot/rendering/rendering';
import { decodeEnvironment } from '../../resources/environment/decode';
import { BackgroundMode } from '../../godot/scene/environment';
import type { EnvironmentSettings } from '../../resources/environment/types';
import { createEnvironmentSettings } from '../../resources/environment/build';
import { drawnSkyOf, showsBackgroundColor, steppedSkyOf } from './drawnSky';

const SKY = decodeSky({}, skyMaterialText('ProceduralSkyMaterial', {}, {})!)!;

const colourSettings = (properties: Record<string, string> = {}) =>
  createEnvironmentSettings(decodeEnvironment({ background_mode: '1', ...properties }), DEFAULT_CLEAR_COLOR);

/** An Environment over a colour background that neither lights nor reflects, changed by `drawn`. */
function settingsWith(drawn: Partial<EnvironmentSettings> = {}): EnvironmentSettings {
  return { ...colourSettings(), skyAmbient: null, skyReflection: false, ...drawn };
}

function overMode(mode: number): Pick<EnvironmentSettings, 'background'> {
  return { background: { ...colourSettings().background, mode } };
}

describe('drawnSkyOf', () => {
  it.each([
    ['shows', overMode(BackgroundMode.BG_SKY)],
    ['lights with', { skyAmbient: { contribution: 1, isAmbientSource: true } }],
    ['reflects', { skyReflection: true }],
  ])('is the sky an Environment %s', (_, drawn) => {
    expect(drawnSkyOf({ settings: settingsWith(drawn), sky: SKY })).toBe(SKY);
  });

  it('is null for a sky the Environment only holds', () => {
    expect(drawnSkyOf({ settings: settingsWith(), sky: SKY })).toBeNull();
  });

  it('is null for an Environment with no sky (edge case)', () => {
    expect(drawnSkyOf({ settings: settingsWith(overMode(BackgroundMode.BG_SKY)), sky: null })).toBeNull();
  });
});

describe('showsBackgroundColor', () => {
  it.each([
    [BackgroundMode.BG_COLOR, true],
    [BackgroundMode.BG_CLEAR_COLOR, true],
    [BackgroundMode.BG_SKY, false],
    [-1, false],
  ])('answers background mode %i with %s', (mode, isShown) => {
    expect(showsBackgroundColor(mode)).toBe(isShown);
  });
});

describe('steppedSkyOf', () => {
  const fogOver = (mode: number) => {
    const { fog } = colourSettings({ fog_enabled: 'true' });
    return steppedSkyOf({ settings: settingsWith({ ...overMode(mode), fog }), sky: SKY });
  };

  it.each([BackgroundMode.BG_COLOR, BackgroundMode.BG_CLEAR_COLOR])(
    'is the sky that depth fog over background mode %i scatters',
    (mode) => {
      expect(fogOver(mode)).toBe(SKY);
    }
  );

  it('is the sky an Environment draws under depth fog', () => {
    expect(fogOver(BackgroundMode.BG_SKY)).toBe(SKY);
  });

  // render_forward_clustered.cpp:2003, :2013
  it.each([BackgroundMode.BG_CANVAS, BackgroundMode.BG_KEEP])(
    'is null for a sky held under depth fog over background mode %i',
    (mode) => {
      expect(fogOver(mode)).toBeNull();
    }
  );

  it('is the sky an Environment draws with no fog', () => {
    const settings = settingsWith(overMode(BackgroundMode.BG_SKY));
    expect(steppedSkyOf({ settings, sky: SKY })).toBe(SKY);
  });

  it('is null for a held sky with no fog (edge case)', () => {
    expect(steppedSkyOf({ settings: settingsWith({ fog: null }), sky: SKY })).toBeNull();
  });
});
