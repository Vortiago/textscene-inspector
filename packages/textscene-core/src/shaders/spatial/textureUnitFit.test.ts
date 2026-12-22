import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { baseMaterialSurface } from '../material/baseMaterialShader.js';
import { MIN_SAMPLERS, samplersOf } from '../template/programLimits.testkit.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { specialiseSpatial } from './spatialBindings.js';
import {
  DROP_ORDER,
  dropNextFeatures,
  featuresToDrop,
  fittedRender,
  fittedRenderOf,
  shownFeatures,
  textureUnitDropOf,
} from './textureUnitFit.js';
import { transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';

const BARE: SpecialisedRender = { drawsDirectionalSoftShadows: false, directionalLights: [] };

/** A render that shows every feature a lit program can drop. */
const EVERY_FEATURE: SpecialisedRender = {
  drawsDirectionalSoftShadows: true,
  directionalLights: [],
  screenSpaceEffects: EVERY_SCREEN_SPACE_EFFECT,
  volumetricFog: VOLUMETRIC_FOG,
  holdsDecals: true,
  pairedLights: { hasSoftShadows: true, hasProjector: true },
  drawsAreaLights: true,
  holdsReflectionProbes: true,
};

const EVERY_BIT = DROP_ORDER.reduce((bits, feature) => bits | feature.bit, 0);

/** A lit StandardMaterial3D with no map. */
const litSpatial = (): TranspiledSpatial =>
  transpileSpatial(baseMaterialSurface('StandardMaterial3D', {}, {}).code);

const samplersNow = (spatial: TranspiledSpatial): number =>
  samplersOf(generatedMaterialProgram(spatial.material).fragment);

/** The fragment samplers of a lit StandardMaterial3D with no map, specialised for `render`. */
function litSamplers(render: SpecialisedRender): number {
  const spatial = litSpatial();
  specialiseSpatial(spatial, render);
  return samplersNow(spatial);
}

/** `spatial` specialised for `render`, then fitted as the nodes handler asks on a 16-unit device. */
function fitted(render: SpecialisedRender, spatial = litSpatial()): TranspiledSpatial {
  specialiseSpatial(spatial, render);
  const samplers = samplersNow(spatial);
  if (samplers > MIN_SAMPLERS)
    spatial.material.onOverTextureUnits?.(samplers, MIN_SAMPLERS, () => samplersNow(spatial));
  return spatial;
}

/** A spatial shader whose own 20 maps pass the device's units with no scene feature shown. */
const MANY_MAPS = [
  'shader_type spatial;',
  ...Array.from({ length: 20 }, (_, index) => `uniform sampler2D map_${index};`),
  'void fragment() {',
  ...Array.from({ length: 20 }, (_, index) => `\tALBEDO += texture(map_${index}, UV).rgb;`),
  '}',
].join('\n');

const bitOf = (name: string): number => DROP_ORDER.find((feature) => feature.name === name)!.bit;

describe('each feature a lit program drops', () => {
  const everySampler = litSamplers(EVERY_FEATURE);

  it.each(DROP_ORDER.map((feature) => [feature.name, feature] as const))(
    'frees the units %s takes in the program',
    (_name, { bit, units }) => {
      expect(everySampler - litSamplers(fittedRender(EVERY_FEATURE, bit))).toBe(units);
    }
  );

  it.each(DROP_ORDER.map((feature) => [feature.name, feature.bit] as const))(
    'hides %s alone from a render that shows every feature',
    (_name, bit) => {
      expect(shownFeatures(fittedRender(EVERY_FEATURE, bit))).toBe(EVERY_BIT & ~bit);
    }
  );

  it('reads with every feature dropped what a render that shows none reads', () => {
    expect(litSamplers(fittedRender(EVERY_FEATURE, EVERY_BIT))).toBe(litSamplers(BARE));
  });
});

describe('shownFeatures', () => {
  it('shows every feature of a render that shows them all', () => {
    expect(shownFeatures(EVERY_FEATURE)).toBe(EVERY_BIT);
  });

  it('shows no feature of a render that leaves each one out (edge case)', () => {
    expect(shownFeatures(BARE)).toBe(0);
  });
});

describe('featuresToDrop', () => {
  it('drops nothing from a program that fits', () => {
    expect(featuresToDrop(EVERY_FEATURE, 0, 0)).toBe(0);
  });

  it('drops the features in their order until the samplers fit', () => {
    const dropped = featuresToDrop(EVERY_FEATURE, 0, 4);

    expect(dropped).toBe(bitOf('SSR') | bitOf('SSIL') | bitOf('SSAO'));
  });

  it('skips a feature the render does not show', () => {
    const withoutFog = { ...EVERY_FEATURE, volumetricFog: undefined };

    expect(featuresToDrop(withoutFog, bitOf('SSR') | bitOf('SSIL') | bitOf('SSAO'), 1)).toBe(bitOf('decals'));
  });

  it('drops the next feature when a build after a drop still declares too many', () => {
    expect(featuresToDrop(EVERY_FEATURE, bitOf('SSR'), 1)).toBe(bitOf('SSIL'));
  });

  it('drops every shown feature left when even that does not fit (edge case)', () => {
    expect(featuresToDrop(EVERY_FEATURE, bitOf('SSR'), 24)).toBe(EVERY_BIT & ~bitOf('SSR'));
  });

  it('drops nothing once every shown feature is dropped, so the caller stops (edge case)', () => {
    expect(featuresToDrop(EVERY_FEATURE, EVERY_BIT, 4)).toBe(0);
  });
});

describe('fittedRender', () => {
  it('hands on the render itself when it drops nothing', () => {
    expect(fittedRender(EVERY_FEATURE, 0)).toBe(EVERY_FEATURE);
  });

  it('keeps the fields no feature reads', () => {
    const fog = { mode: 1, color: new THREE.Color(), sunScatter: 0 } as unknown as SpecialisedRender['fog'];
    const render = { ...EVERY_FEATURE, fog, usesLightmap: true, quality: undefined };

    const kept = fittedRender(render, EVERY_BIT);

    expect([kept.fog, kept.usesLightmap, kept.directionalLights]).toEqual([
      fog,
      true,
      render.directionalLights,
    ]);
  });

  it('shows no feature that the render does not show (edge case)', () => {
    expect(shownFeatures(fittedRender(BARE, EVERY_BIT))).toBe(0);
  });
});

describe('fittedRenderOf', () => {
  it('hands on the render itself for a spatial that dropped nothing', () => {
    expect(fittedRenderOf({} as TranspiledSpatial, EVERY_FEATURE)).toBe(EVERY_FEATURE);
  });

  it('hides the features dropped for the render', () => {
    const spatial = {} as TranspiledSpatial;
    fittedRenderOf(spatial, EVERY_FEATURE);
    dropNextFeatures(spatial, MIN_SAMPLERS + 2, MIN_SAMPLERS);

    expect(shownFeatures(fittedRenderOf(spatial, EVERY_FEATURE))).toBe(EVERY_BIT & ~bitOf('SSR'));
  });

  it('keeps a render of other shown features whole (edge case)', () => {
    const spatial = {} as TranspiledSpatial;
    fittedRenderOf(spatial, EVERY_FEATURE);
    dropNextFeatures(spatial, MIN_SAMPLERS + 2, MIN_SAMPLERS);
    const withoutFog = { ...EVERY_FEATURE, volumetricFog: undefined };

    expect(fittedRenderOf(spatial, withoutFog)).toBe(withoutFog);
  });
});

describe('dropNextFeatures', () => {
  it('hands back the last render, to specialise again', () => {
    const spatial = {} as TranspiledSpatial;
    fittedRenderOf(spatial, EVERY_FEATURE);

    expect(dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS)).toBe(EVERY_FEATURE);
  });

  it('drops nothing from a spatial with no render yet', () => {
    expect(dropNextFeatures({} as TranspiledSpatial, MIN_SAMPLERS + 1, MIN_SAMPLERS)).toBeNull();
  });

  it('drops nothing from a render that shows no feature (edge case)', () => {
    const spatial = {} as TranspiledSpatial;
    fittedRenderOf(spatial, BARE);

    expect(dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS)).toBeNull();
  });
});

describe('a lit program past the texture units of a 16-unit device', () => {
  it('drops features until the program fits', () => {
    expect(samplersNow(fitted(EVERY_FEATURE))).toBeLessThanOrEqual(MIN_SAMPLERS);
  });

  it('names the features it drops in their order, with the limit', () => {
    expect(textureUnitDropOf(fitted(EVERY_FEATURE))).toEqual({
      features: ['SSR', 'SSIL', 'SSAO', 'volumetric fog', 'decals'],
      limit: MIN_SAMPLERS,
    });
  });

  it('drops nothing from a program that fits', () => {
    expect(textureUnitDropOf(fitted(BARE))).toBeNull();
  });

  it('builds the next program of the same render without the features it dropped', () => {
    const spatial = fitted(EVERY_FEATURE);
    specialiseSpatial(spatial, BARE);

    specialiseSpatial(spatial, EVERY_FEATURE);

    expect(samplersNow(spatial)).toBeLessThanOrEqual(MIN_SAMPLERS);
  });

  it('fits a lightmapped draw of the same features apart, as its lightmap takes two more units', () => {
    const spatial = fitted({ ...EVERY_FEATURE, usesLightmap: true }, fitted(EVERY_FEATURE));

    expect(textureUnitDropOf(spatial)?.features).toEqual([
      'SSR',
      'SSIL',
      'SSAO',
      'volumetric fog',
      'decals',
      'light projectors',
    ]);
  });

  it('drops every feature from a material whose own maps pass the limit (edge case)', () => {
    const spatial = fitted(EVERY_FEATURE, transpileSpatial(MANY_MAPS));

    expect(textureUnitDropOf(spatial)?.features).toEqual(DROP_ORDER.map((feature) => feature.name));
  });

  it('leaves a gl_compatibility program to the device, as it shows no feature to drop (edge case)', () => {
    const spatial = transpileSpatial(MANY_MAPS, { renderingMethod: 'gl_compatibility' });

    expect(spatial.material.onOverTextureUnits).toBeNull();
  });
});
