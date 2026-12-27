import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_MATERIAL_SHADER } from '../../godot/rendering/materials/defaultMaterial.js';
import { MIN_SAMPLERS } from '../template/programLimits.testkit.js';
import {
  GODOT_SHADER_QUALITY,
  type EverySpecialisedField,
  type SpecialisedRender,
} from './packedSpecialisation.js';
import { specialiseSpatial } from './spatialBindings.js';
import {
  dropNextFeatures,
  dropsToRestore,
  fittedRenderOf,
  precompileRenderOf,
  textureUnitDropOf,
} from './textureUnitFit.js';
import {
  BARE,
  DROP_TABLE,
  EVERY_FEATURE,
  fitted,
  LIT_BUILDS_TIMEOUT_MS,
  litSamplers,
  litSpatial,
  samplersAfterEachDrop,
  samplersNow,
} from './textureUnitFit.testkit.js';
import { EVERY_SCREEN_SPACE_EFFECT, VOLUMETRIC_FOG } from './sceneFeatures.testkit.js';
import { disposeSpatial, transpileSpatial, type TranspiledSpatial } from './transpileSpatial.js';

const DROP_ORDER_NAMES = DROP_TABLE.map(([name]) => name);

/** A spatial shader whose own 20 maps pass the device's units with no scene feature shown. */
const MANY_MAPS = [
  'shader_type spatial;',
  ...Array.from({ length: 20 }, (_, index) => `uniform sampler2D map_${index};`),
  'void fragment() {',
  ...Array.from({ length: 20 }, (_, index) => `\tALBEDO += texture(map_${index}, UV).rgb;`),
  '}',
].join('\n');

/** A render of every feature and every field, `draw` in each field no shown feature fixes. */
function renderOfDraw(draw: number): EverySpecialisedField {
  const quality = {
    ...GODOT_SHADER_QUALITY,
    decalsUseMipmaps: false,
    usesLightmapBicubicFilter: false,
    projectorsUseMipmaps: false,
  };
  return {
    ...EVERY_FEATURE,
    fog: { mode: draw, color: new THREE.Color(draw, 0, 0) } as unknown as SpecialisedRender['fog'],
    directionalLights: [{ draw }] as unknown as SpecialisedRender['directionalLights'],
    sky: { radianceSize: draw } as unknown as SpecialisedRender['sky'],
    screenSpaceEffects: { ...EVERY_SCREEN_SPACE_EFFECT, lightAffect: draw, aoChannelAffect: draw },
    volumetricFog: { ...VOLUMETRIC_FOG, draw } as unknown as SpecialisedRender['volumetricFog'],
    quality: { ...quality, decalsUseMipmaps: draw % 2 === 0 },
    usesLightmap: true,
    pairedLights: { hasSoftShadows: true, hasProjector: true },
    drawsAreaLights: true,
    holdsDecals: true,
    holdsReflectionProbes: true,
    heldLights: { omni: draw % 2 === 0, spot: true },
    holdsAtMostOneSun: draw % 2 === 0,
    drawsDirectionalSoftShadows: true,
  };
}

/** A spatial with no program, after `render` drops features for each count of samplers in `overLimit`. */
function droppedFor(render: SpecialisedRender, ...overLimit: number[]): TranspiledSpatial {
  const spatial = {} as TranspiledSpatial;
  fittedRenderOf(spatial, render);
  for (const over of overLimit) dropNextFeatures(spatial, MIN_SAMPLERS + over, MIN_SAMPLERS);
  return spatial;
}

describe('the features a lit program drops', () => {
  let samplersAfter: number[] = [];
  // One sweep of 11 programs at about 1 s each, past the 10 s hook budget on a loaded host.
  beforeAll(() => {
    samplersAfter = samplersAfterEachDrop();
  }, 60_000);

  it.each(DROP_TABLE.map(([name, units], index) => [name, units, index] as const))(
    'frees the samplers %s adds to the program',
    (_name, units, index) => {
      expect(samplersAfter[index]! - samplersAfter[index + 1]!).toBe(units);
    }
  );

  it('reads with every feature dropped what a render that shows none reads', () => {
    expect(samplersAfter[DROP_TABLE.length]).toBe(litSamplers(BARE));
  });
});

describe('dropNextFeatures', () => {
  it('drops the next feature in their order for each build one sampler over the limit', () => {
    const spatial = droppedFor(EVERY_FEATURE);

    const dropsAfterEachBuild = DROP_TABLE.map(() => {
      dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS);
      return textureUnitDropOf(spatial)?.features;
    });

    expect(dropsAfterEachBuild).toEqual(
      DROP_ORDER_NAMES.map((_, index) => DROP_ORDER_NAMES.slice(0, index + 1))
    );
  });

  it.each(DROP_TABLE.map(([name, units], index) => [name, units, index] as const))(
    'counts the samplers %s frees as %i, no more and no fewer',
    (_name, units, index) => {
      const prefix = DROP_TABLE.slice(0, index).map(() => 1);
      const droppedOver = (over: number) =>
        textureUnitDropOf(droppedFor(EVERY_FEATURE, ...prefix, over))?.features;

      expect(droppedOver(units)).toEqual(DROP_ORDER_NAMES.slice(0, index + 1));
      expect(droppedOver(units + 1)).toEqual(DROP_ORDER_NAMES.slice(0, index + 2));
    }
  );

  it('hands back the last render, to specialise again', () => {
    const spatial = {} as TranspiledSpatial;
    fittedRenderOf(spatial, EVERY_FEATURE);

    expect(dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS)).toBe(EVERY_FEATURE);
  });

  it('drops the features in their order until they free the samplers over the limit', () => {
    expect(textureUnitDropOf(droppedFor(EVERY_FEATURE, 4))?.features).toEqual(['SSR', 'SSIL', 'SSAO']);
  });

  it('skips a feature the render does not show', () => {
    const withoutFog = { ...EVERY_FEATURE, volumetricFog: undefined };

    expect(textureUnitDropOf(droppedFor(withoutFog, 4, 1))?.features).toEqual([
      'SSR',
      'SSIL',
      'SSAO',
      'decals',
    ]);
  });

  it('drops the next feature when a build after a drop still declares too many', () => {
    expect(textureUnitDropOf(droppedFor(EVERY_FEATURE, 1, 1))?.features).toEqual(['SSR', 'SSIL']);
  });

  it('drops nothing from a program that fits', () => {
    const spatial = droppedFor(EVERY_FEATURE);

    expect(dropNextFeatures(spatial, MIN_SAMPLERS, MIN_SAMPLERS)).toBeNull();
  });

  it('drops nothing from a spatial with no render yet', () => {
    expect(dropNextFeatures({} as TranspiledSpatial, MIN_SAMPLERS + 1, MIN_SAMPLERS)).toBeNull();
  });

  it('drops every shown feature left when even that does not fit (edge case)', () => {
    expect(textureUnitDropOf(droppedFor(EVERY_FEATURE, 1, 24))?.features).toEqual(DROP_ORDER_NAMES);
  });

  it('drops nothing once every shown feature is dropped, so the caller stops (edge case)', () => {
    const spatial = droppedFor(EVERY_FEATURE, 24);

    expect(dropNextFeatures(spatial, MIN_SAMPLERS + 4, MIN_SAMPLERS)).toBeNull();
  });

  it('drops nothing from a render that shows no feature (edge case)', () => {
    expect(dropNextFeatures(droppedFor(BARE), MIN_SAMPLERS + 1, MIN_SAMPLERS)).toBeNull();
  });
});

describe('dropsToRestore', () => {
  it('answers the render to specialise again', () => {
    const spatial = droppedFor(EVERY_FEATURE, 1);
    const restore = dropsToRestore(spatial);
    dropNextFeatures(spatial, MIN_SAMPLERS + 24, MIN_SAMPLERS);

    expect(restore()).toBe(EVERY_FEATURE);
  });

  it('puts back what the render dropped before', () => {
    const spatial = droppedFor(EVERY_FEATURE, 1);
    const restore = dropsToRestore(spatial);
    dropNextFeatures(spatial, MIN_SAMPLERS + 24, MIN_SAMPLERS);

    restore();

    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
  });

  it('forgets every drop of a render that dropped nothing before', () => {
    const spatial = droppedFor(EVERY_FEATURE);
    const restore = dropsToRestore(spatial);
    dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS);

    restore();

    expect(textureUnitDropOf(spatial)).toBeNull();
  });

  it('keeps the drops of another render when it forgets the drops of this one', () => {
    const lightmapped = { ...EVERY_FEATURE, usesLightmap: true };
    const spatial = droppedFor(lightmapped, 1);
    fittedRenderOf(spatial, EVERY_FEATURE);
    const restore = dropsToRestore(spatial);
    dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS);

    restore();
    fittedRenderOf(spatial, lightmapped);

    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
  });

  it('answers no render for a spatial with none yet (edge case)', () => {
    expect(dropsToRestore({} as TranspiledSpatial)()).toBeNull();
  });
});

describe('fittedRenderOf', () => {
  it('hands on the render itself for a spatial that dropped nothing', () => {
    expect(fittedRenderOf({} as TranspiledSpatial, EVERY_FEATURE)).toBe(EVERY_FEATURE);
  });

  it('hides the features dropped for the render', () => {
    const effects = fittedRenderOf(droppedFor(EVERY_FEATURE, 2), EVERY_FEATURE).screenSpaceEffects;

    expect([effects?.reflection, effects?.indirectLight]).toEqual([
      null,
      EVERY_FEATURE.screenSpaceEffects?.indirectLight,
    ]);
  });

  it('keeps the fields of the render that no dropped feature reads', () => {
    const render = renderOfDraw(1);

    const kept = fittedRenderOf(droppedFor(render, 2), render);

    expect(kept).toEqual({
      ...render,
      screenSpaceEffects: { ...render.screenSpaceEffects, reflection: null },
    });
  });

  it("writes each kept field of a later draw's render, not the earlier draw's", () => {
    const spatial = droppedFor(renderOfDraw(1), 2);
    fittedRenderOf(spatial, renderOfDraw(1));
    const render = renderOfDraw(2);

    const kept = fittedRenderOf(spatial, render);

    expect(kept).toEqual({
      ...render,
      screenSpaceEffects: { ...render.screenSpaceEffects, reflection: null },
    });
  });

  it('rewrites one fitted render of a spatial in place for each draw, so a fit adds no object to a draw', () => {
    const spatial = droppedFor(renderOfDraw(1), 24);
    const first = fittedRenderOf(spatial, renderOfDraw(1));
    const { screenSpaceEffects, pairedLights } = first;

    const next = fittedRenderOf(spatial, renderOfDraw(2));

    expect(next).toBe(first);
    expect(next.screenSpaceEffects).toBe(screenSpaceEffects);
    expect(next.pairedLights).toBe(pairedLights);
  });

  it('keeps a render of other shown features whole (edge case)', () => {
    const spatial = droppedFor(EVERY_FEATURE, 2);
    const withoutFog = { ...EVERY_FEATURE, volumetricFog: undefined };

    expect(fittedRenderOf(spatial, withoutFog)).toBe(withoutFog);
  });
});

describe('precompileRenderOf', () => {
  const compact = { ...BARE, heldLights: { omni: false, spot: false }, holdsAtMostOneSun: true };

  it('has no render before the first specialisation', () => {
    const spatial = litSpatial();
    expect(precompileRenderOf(spatial)).toBeNull();
    disposeSpatial(spatial);
  });

  it('widens only the positional lists for vertex lighting', () => {
    const spatial = transpileSpatial('shader_type spatial; render_mode vertex_lighting;');
    specialiseSpatial(spatial, compact);
    expect(precompileRenderOf(spatial)).toEqual({ ...BARE, holdsAtMostOneSun: true });
    disposeSpatial(spatial);
  });

  it('keeps the sampler budget of a Mobile program with fixed light loops', () => {
    const spatial = transpileSpatial(DEFAULT_MATERIAL_SHADER, { renderingMethod: 'mobile' });
    specialiseSpatial(spatial, compact);
    expect(precompileRenderOf(spatial)).toBe(compact);
    disposeSpatial(spatial);
  });
});

describe(
  'a lit program past the texture units of a 16-unit device',
  { timeout: LIT_BUILDS_TIMEOUT_MS },
  () => {
    it('keeps all requested features for a precompile after fitting the program', () => {
      const spatial = fitted(EVERY_FEATURE);
      expect(samplersNow(spatial)).toBeLessThanOrEqual(MIN_SAMPLERS);
      expect(precompileRenderOf(spatial)).toBe(EVERY_FEATURE);
    });

    it('names the features it drops in their order, with the limit', () => {
      expect(textureUnitDropOf(fitted(EVERY_FEATURE))).toEqual({
        features: ['SSR', 'SSIL', 'SSAO', 'volumetric fog', 'decals'],
        limit: MIN_SAMPLERS,
      });
    });

    it('builds the next program of the same render without the features it dropped', () => {
      const spatial = fitted(EVERY_FEATURE);
      specialiseSpatial(spatial, BARE);

      specialiseSpatial(spatial, EVERY_FEATURE);

      expect(samplersNow(spatial)).toBeLessThanOrEqual(MIN_SAMPLERS);
    });

    it('restores reflections when the last omni leaves and the program fits without its atlas', () => {
      const plain = {
        ...EVERY_FEATURE,
        drawsAreaLights: false,
        pairedLights: undefined,
        heldLights: { omni: true, spot: false },
      };
      const empty = { ...plain, heldLights: { omni: false, spot: false } };
      expect(litSamplers(plain)).toBeGreaterThan(MIN_SAMPLERS);
      const fresh = litSamplers(empty);
      expect(fresh).toBeLessThanOrEqual(MIN_SAMPLERS);
      const spatial = fitted(plain);
      expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
      specialiseSpatial(spatial, empty);
      expect(textureUnitDropOf(spatial)).toBeNull();
      expect(samplersNow(spatial)).toBe(fresh);
      specialiseSpatial(spatial, plain);
      expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
    });

    it('keeps the drops of a draw with no lightmap apart from the drops of a lightmapped draw', () => {
      const spatial = fitted({ ...EVERY_FEATURE, usesLightmap: true }, fitted(EVERY_FEATURE));

      specialiseSpatial(spatial, EVERY_FEATURE);

      expect(textureUnitDropOf(spatial)?.features).toEqual([
        'SSR',
        'SSIL',
        'SSAO',
        'volumetric fog',
        'decals',
      ]);
    });

    it('drops one feature more from a lightmapped draw of the same features, as its lightmap takes 2 units', () => {
      const spatial = fitted({ ...EVERY_FEATURE, usesLightmap: true });

      expect(textureUnitDropOf(spatial)?.features).toEqual([
        'SSR',
        'SSIL',
        'SSAO',
        'volumetric fog',
        'decals',
        'light projectors',
      ]);
    });

    it('drops no feature from a material whose own maps pass the limit, which no drop fits (edge case)', () => {
      const spatial = fitted(EVERY_FEATURE, transpileSpatial(MANY_MAPS));

      expect(textureUnitDropOf(spatial)).toBeNull();
    });

    it('leaves a gl_compatibility program to the device, as it shows no feature to drop (edge case)', () => {
      const spatial = transpileSpatial(MANY_MAPS, { renderingMethod: 'gl_compatibility' });

      expect(spatial.material.onOverTextureUnits).toBeNull();
    });
  }
);
