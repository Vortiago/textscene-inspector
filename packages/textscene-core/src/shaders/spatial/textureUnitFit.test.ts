import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { baseMaterialSurface } from '../material/baseMaterialShader.js';
import { samplersOf } from '../template/programLimits.testkit.js';
import type { SpecialisedRender } from './packedSpecialisation.js';
import { specialiseSpatial } from './spatialBindings.js';
import {
  DROP_ORDER,
  featuresToDrop,
  fittedRender,
  shownFeatures,
  textureUnitDropOf,
} from './textureUnitFit.js';
import { transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';

const BARE: SpecialisedRender = { drawsDirectionalSoftShadows: false, directionalLights: [] };

const NOTHING_SHOWN: SpecialisedRender = { ...BARE, holdsReflectionProbes: false };

/** A render that shows every feature a lit program can drop. */
const EVERY_FEATURE: SpecialisedRender = {
  drawsDirectionalSoftShadows: true,
  directionalLights: [],
  screenSpaceEffects: {
    showsOcclusion: true,
    occlusion: new THREE.Texture(),
    lightAffect: 0,
    aoChannelAffect: 0,
    indirectLight: new THREE.Texture(),
    reflection: new THREE.Texture(),
    reflectionMipLevel: new THREE.Texture(),
    resolvesReflection: true,
  },
  volumetricFog: {
    volume: new THREE.Data3DTexture(),
    inverseLength: 1,
    inverseDetailSpread: 1,
    skyAffect: 1,
    isLegacyBlending: false,
  },
  holdsDecals: true,
  pairedLights: { hasSoftShadows: true, hasProjector: true },
  drawsAreaLights: true,
  holdsReflectionProbes: true,
};

const EVERY_BIT = DROP_ORDER.reduce((bits, feature) => bits | feature.bit, 0);

/** The texture units of the devices WebGL 2 promises the least, as ANGLE on Direct3D 11 gives. */
const DEVICE_UNITS = 16;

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

/** The samplers of the program `spatial` builds once it refits as the nodes handler asks it to. */
function fittedSamplers(spatial: TranspiledSpatial): number {
  let samplers = samplersNow(spatial);
  while (samplers > DEVICE_UNITS && spatial.material.onOverTextureUnits?.(samplers, DEVICE_UNITS))
    samplers = samplersNow(spatial);
  return samplers;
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
    expect(litSamplers(fittedRender(EVERY_FEATURE, EVERY_BIT))).toBe(litSamplers(NOTHING_SHOWN));
  });
});

describe('shownFeatures', () => {
  it('shows every feature of a render that shows them all', () => {
    expect(shownFeatures(EVERY_FEATURE)).toBe(EVERY_BIT);
  });

  it('shows the reflection probes of a render that leaves out whether the scene holds one', () => {
    expect(shownFeatures(BARE)).toBe(bitOf('reflection probes'));
  });

  it('shows no feature of a render whose scene holds no probe and shows nothing else (edge case)', () => {
    expect(shownFeatures(NOTHING_SHOWN)).toBe(0);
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

    const fitted = fittedRender(render, EVERY_BIT);

    expect([fitted.fog, fitted.usesLightmap, fitted.directionalLights]).toEqual([
      fog,
      true,
      render.directionalLights,
    ]);
  });
});

describe('a lit program past the texture units of a 16-unit device', () => {
  it('drops features until the program fits', () => {
    const spatial = litSpatial();
    specialiseSpatial(spatial, EVERY_FEATURE);

    expect(fittedSamplers(spatial)).toBeLessThanOrEqual(DEVICE_UNITS);
  });

  it('names the features it drops in their order, with the limit', () => {
    const spatial = litSpatial();
    specialiseSpatial(spatial, EVERY_FEATURE);
    fittedSamplers(spatial);

    expect(textureUnitDropOf(spatial)).toEqual({
      features: ['SSR', 'SSIL', 'SSAO', 'volumetric fog', 'decals'],
      limit: DEVICE_UNITS,
    });
  });

  it('drops nothing from a program that fits', () => {
    const spatial = litSpatial();
    specialiseSpatial(spatial, NOTHING_SHOWN);
    fittedSamplers(spatial);

    expect(textureUnitDropOf(spatial)).toBeNull();
  });

  it('builds the next program of the same render without the features it dropped', () => {
    const spatial = litSpatial();
    specialiseSpatial(spatial, EVERY_FEATURE);
    fittedSamplers(spatial);
    specialiseSpatial(spatial, NOTHING_SHOWN);

    specialiseSpatial(spatial, EVERY_FEATURE);

    expect(samplersNow(spatial)).toBeLessThanOrEqual(DEVICE_UNITS);
  });

  it('fits a lightmapped draw of the same features apart, as its lightmap takes two more units', () => {
    const spatial = litSpatial();
    specialiseSpatial(spatial, EVERY_FEATURE);
    fittedSamplers(spatial);
    specialiseSpatial(spatial, { ...EVERY_FEATURE, usesLightmap: true });
    fittedSamplers(spatial);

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
    const spatial = transpileSpatial(MANY_MAPS);
    specialiseSpatial(spatial, EVERY_FEATURE);
    fittedSamplers(spatial);

    expect(textureUnitDropOf(spatial)?.features).toEqual(DROP_ORDER.map((feature) => feature.name));
  });

  it('leaves a gl_compatibility program to the device, as it shows no feature to drop (edge case)', () => {
    const spatial = transpileSpatial(MANY_MAPS, { renderingMethod: 'gl_compatibility' });

    expect(spatial.material.onOverTextureUnits).toBeNull();
  });

  it('asks for no other build once it has nothing left to drop (edge case)', () => {
    const spatial = transpileSpatial(MANY_MAPS);
    specialiseSpatial(spatial, EVERY_FEATURE);
    const samplers = fittedSamplers(spatial);

    expect(spatial.material.onOverTextureUnits?.(samplers, DEVICE_UNITS)).toBe(false);
  });
});
