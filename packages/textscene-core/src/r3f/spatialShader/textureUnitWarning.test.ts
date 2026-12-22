import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { BoundNodeMaterial } from '../../shaders/uniforms/boundMaterial.js';
import type { SpecialisedRender } from '../../shaders/spatial/packedSpecialisation.js';
import { MIN_SAMPLERS } from '../../shaders/template/programLimits.testkit.js';
import { dropNextFeatures, fittedRenderOf } from '../../shaders/spatial/textureUnitFit.js';
import type { TranspiledSpatial } from '../../shaders/spatial/transpileSpatial.js';
import type { SurfaceShader } from './surfaceShader.js';
import { warnOnEachFit } from './textureUnitWarning.js';

/** A render with decals and area lights. */
const RENDER: SpecialisedRender = {
  drawsDirectionalSoftShadows: false,
  holdsReflectionProbes: false,
  directionalLights: [],
  holdsDecals: true,
  drawsAreaLights: true,
};

/** A spatial of last render `RENDER`, whose fit drops the next features on each call and answers `fits`. */
function spatialFitting(fits = () => true): TranspiledSpatial {
  const spatial = { material: new BoundNodeMaterial() } as TranspiledSpatial;
  fittedRenderOf(spatial, RENDER);
  spatial.material.onOverTextureUnits = (samplers, limit) => {
    dropNextFeatures(spatial, samplers, limit);
    return fits();
  };
  return spatial;
}

const generatedShader = (): SurfaceShader => ({ generatedFor: 'StandardMaterial3D' }) as SurfaceShader;

/** Hands `spatial`'s material a program `over` samplers past the 16 units, as the nodes handler does. */
const fitPast = (spatial: TranspiledSpatial, over: number): boolean | undefined =>
  spatial.material.onOverTextureUnits?.(MIN_SAMPLERS + over, MIN_SAMPLERS, () => MIN_SAMPLERS);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('warnOnEachFit', () => {
  it('names the features a fitted program draws without and the units of the device', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialFitting();
    warnOnEachFit(generatedShader(), spatial);

    fitPast(spatial, 5);

    expect(warn.mock.calls).toEqual([
      [
        '[material] The previewer draws the shader Godot generates for this StandardMaterial3D ' +
          'without decals and area lights: its program needs more than the 16 texture units this device has.',
      ],
    ]);
  });

  it('warns once for the features a build drops, whichever render drops them', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialFitting();
    warnOnEachFit(generatedShader(), spatial);
    fitPast(spatial, 1);
    fittedRenderOf(spatial, { ...RENDER, usesLightmap: true });

    fitPast(spatial, 1);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('warns again when a later fit of the build drops more features', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialFitting();
    warnOnEachFit(generatedShader(), spatial);
    fitPast(spatial, 1);

    fitPast(spatial, 1);

    expect(warn.mock.calls.map(([line]) => String(line).match(/without (.+):/)?.[1])).toEqual([
      'decals',
      'decals and area lights',
    ]);
  });

  it('warns once for the builds of one shader that drop the same features, as lightmapped meshes do', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const shader = generatedShader();
    const [firstMesh, secondMesh] = [spatialFitting(), spatialFitting()];
    warnOnEachFit(shader, firstMesh);
    warnOnEachFit(shader, secondMesh);
    fitPast(firstMesh, 1);

    fitPast(secondMesh, 1);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('warns again for another material that drops the same features', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const [firstMaterial, secondMaterial] = [spatialFitting(), spatialFitting()];
    warnOnEachFit(generatedShader(), firstMaterial);
    warnOnEachFit(generatedShader(), secondMaterial);
    fitPast(firstMaterial, 1);

    fitPast(secondMaterial, 1);

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('warns again for another build of the same shader, which drops its own features', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const shader = generatedShader();
    const [staticBuild, skinnedBuild] = [spatialFitting(), spatialFitting()];
    warnOnEachFit(shader, staticBuild);
    warnOnEachFit(shader, skinnedBuild);
    fitPast(staticBuild, 1);

    fitPast(skinnedBuild, 3);

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('logs nothing for a program that stays past the units with every feature dropped', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialFitting(() => false);
    warnOnEachFit(generatedShader(), spatial);

    fitPast(spatial, 5);

    expect(warn).not.toHaveBeenCalled();
  });

  it('answers whether the program fits, as the fit it wraps does', () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const spatial = spatialFitting(() => false);
    warnOnEachFit(generatedShader(), spatial);

    expect(fitPast(spatial, 5)).toBe(false);
  });

  it('leaves a material with no fit, as a gl_compatibility program has (edge case)', () => {
    const spatial = { material: new BoundNodeMaterial() } as TranspiledSpatial;

    warnOnEachFit(generatedShader(), spatial);

    expect(spatial.material.onOverTextureUnits).toBeNull();
  });
});
