import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import type { SpecialisedRender } from '../../shaders/spatial/packedSpecialisation.js';
import { MIN_SAMPLERS } from '../../shaders/template/programLimits.testkit.js';
import { dropNextFeatures, fittedRenderOf } from '../../shaders/spatial/textureUnitFit.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import type { SurfaceShader } from './surfaceShader.js';
import { warnOfDroppedFeatures } from './textureUnitWarning.js';

/** A render with decals and area lights. */
const RENDER: SpecialisedRender = {
  drawsDirectionalSoftShadows: false,
  directionalLights: [],
  holdsDecals: true,
  drawsAreaLights: true,
};

/** A spatial whose last render is `RENDER`. */
function spatialOfRender(): TranspiledSpatial {
  const spatial = {} as TranspiledSpatial;
  fittedRenderOf(spatial, RENDER);
  return spatial;
}

const generatedShader = (): SurfaceShader => ({ generatedFor: 'StandardMaterial3D' }) as SurfaceShader;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('warnOfDroppedFeatures', () => {
  it('names the features the program draws without and the units of the device', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialOfRender();
    dropNextFeatures(spatial, MIN_SAMPLERS + 5, MIN_SAMPLERS);

    warnOfDroppedFeatures(generatedShader(), spatial);

    expect(warn.mock.calls).toEqual([
      [
        '[material] The previewer draws the shader Godot generates for this StandardMaterial3D ' +
          'without decals, area lights: its program needs more than the 16 texture units this device has.',
      ],
    ]);
  });

  it('warns once for a material, whatever programs it builds after', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialOfRender();
    const shader = generatedShader();
    dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS);
    warnOfDroppedFeatures(shader, spatial);
    dropNextFeatures(spatial, MIN_SAMPLERS + 1, MIN_SAMPLERS);

    warnOfDroppedFeatures(shader, spatial);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('logs nothing for a material whose program fits', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    warnOfDroppedFeatures(generatedShader(), spatialOfRender());

    expect(warn).not.toHaveBeenCalled();
  });
});
