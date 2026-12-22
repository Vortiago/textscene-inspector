import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { MIN_SAMPLERS } from '../template/programLimits.testkit.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { textureUnitDropOf } from './textureUnitFit.js';
import {
  BARE,
  DROP_TABLE,
  EVERY_FEATURE,
  fitted,
  LIT_BUILDS_TIMEOUT_MS,
  litSamplers,
  litSpatial,
} from './textureUnitFit.testkit.js';

/** Godot 4.6.3's Forward+ renderer draws no area light. */
const EVERY_GODOT_FEATURE: SpecialisedRender = { ...EVERY_FEATURE, drawsAreaLights: false };

/** The features of `unit-standard-material-past-16-units.tscn`: screen-space effects, fog and a decal. */
const WARP_FIXTURE_FEATURES: SpecialisedRender = {
  ...BARE,
  screenSpaceEffects: EVERY_SCREEN_SPACE_EFFECT,
  volumetricFog: VOLUMETRIC_FOG,
  holdsDecals: true,
};

/** The lavapipe and SwiftShader `MAX_TEXTURE_IMAGE_UNITS` of the reference harness. */
const HARNESS_UNITS = 32;

/** Every map of a StandardMaterial3D but refraction, as `unit-material-every-map-every-feature.tscn` sets. */
const EVERY_MAP = [
  'emission_enabled',
  'normal_enabled',
  'bent_normal_enabled',
  'rim_enabled',
  'clearcoat_enabled',
  'anisotropy_enabled',
  'ao_enabled',
  'heightmap_enabled',
  'subsurf_scatter_enabled',
  'subsurf_scatter_transmittance_enabled',
  'backlight_enabled',
  'detail_enabled',
];

/** The maps of the balls of `unit-standard-material-every-feature.tscn` and the WARP fixture. */
const THREE_MAPS = ['normal_enabled', 'ao_enabled', 'emission_enabled'];

// Line endings normalised: a CRLF checkout ends each table row with `\r`.
const SHADOW_DOC = readFileSync(
  join(import.meta.dirname, '../shadows/directional/directionalShadow.md'),
  'utf8'
).replaceAll('\r\n', '\n');
const UNITS_SECTION = SHADOW_DOC.slice(
  SHADOW_DOC.indexOf('### Texture units'),
  SHADOW_DOC.indexOf('### The other designs')
);

/** The count that `pattern` captures in the texture units section of `directionalShadow.md`. */
function documentedCount(pattern: RegExp): number {
  const [, count] = UNITS_SECTION.match(pattern) ?? [];
  return Number(count);
}

describe('the texture units that directionalShadow.md documents', { timeout: LIT_BUILDS_TIMEOUT_MS }, () => {
  it('counts the samplers of a default StandardMaterial3D in a scene that shows no feature', () => {
    expect(documentedCount(/default StandardMaterial3D declares (\d+) samplers/)).toBe(litSamplers(BARE));
  });

  it('lists each feature with its samplers, in the order a program drops them', () => {
    const rows = [...UNITS_SECTION.matchAll(/^\| ([^|]+) \| (\d+) \|$/gm)].map(([, name, samplers]) => [
      name,
      Number(samplers),
    ]);

    expect(rows).toEqual(DROP_TABLE);
  });

  it('counts the samplers that a lightmap adds to a draw', () => {
    const lightmapSamplers = litSamplers({ ...BARE, usesLightmap: true }) - litSamplers(BARE);

    expect(documentedCount(/lightmapped draw declares (\d+) more samplers/)).toBe(lightmapSamplers);
  });
});

describe('the fixtures past the texture units of a device', { timeout: LIT_BUILDS_TIMEOUT_MS }, () => {
  it('draws a ball of every map under every Godot 4.6.3 feature without SSR alone', () => {
    const spatial = fitted(EVERY_GODOT_FEATURE, litSpatial(EVERY_MAP), HARNESS_UNITS);

    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
  });

  it('draws a default floor under every Godot 4.6.3 feature with every feature', () => {
    expect(textureUnitDropOf(fitted(EVERY_GODOT_FEATURE, litSpatial(), HARNESS_UNITS))).toBeNull();
  });

  it('draws a ball of a normal, an AO and an emission map under every Godot 4.6.3 feature whole', () => {
    expect(textureUnitDropOf(fitted(EVERY_GODOT_FEATURE, litSpatial(THREE_MAPS), HARNESS_UNITS))).toBeNull();
  });

  it('drops the first features in their order from that ball on a 16-unit device', () => {
    expect(textureUnitDropOf(fitted(EVERY_GODOT_FEATURE, litSpatial(THREE_MAPS)))).toEqual({
      features: ['SSR', 'SSIL', 'SSAO', 'volumetric fog', 'decals'],
      limit: MIN_SAMPLERS,
    });
  });

  it('draws the ball of the D3D11 WARP fixture without SSR alone on a 16-unit device', () => {
    expect(textureUnitDropOf(fitted(WARP_FIXTURE_FEATURES, litSpatial(THREE_MAPS)))?.features).toEqual([
      'SSR',
    ]);
  });
});
