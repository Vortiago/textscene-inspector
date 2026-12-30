import { describe, expect, it } from 'vitest';
import { decodeSky } from '../../resources/sky/decode';
import { skyMaterialText } from '../../resources/sky/skyMaterialText';
import { previewEnvironment } from '../preview/godotPreviewLighting';
import { BackgroundMode } from '../../godot/scene/environment';
import type { EnvironmentSettings } from '../../resources/environment/types';
import { drawnSkyOf } from './drawnSky';

const SKY = decodeSky({}, skyMaterialText('ProceduralSkyMaterial', {}, {})!)!;

/** An Environment over a colour background that neither lights nor reflects, changed by `drawn`. */
function settingsWith(drawn: Partial<EnvironmentSettings> = {}): EnvironmentSettings {
  const { settings } = previewEnvironment();
  return {
    ...settings,
    ...overMode(BackgroundMode.BG_COLOR),
    skyAmbient: null,
    skyReflection: false,
    ...drawn,
  };
}

function overMode(mode: EnvironmentSettings['background']['mode']): Pick<EnvironmentSettings, 'background'> {
  return { background: { ...previewEnvironment().settings.background, mode } };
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
