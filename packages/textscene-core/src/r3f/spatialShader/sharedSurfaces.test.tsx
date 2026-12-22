import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  projectLightProjectorFilter,
  projectRoughnessLimiter,
  projectSampling,
} from '../../parser/projectSettingsParser';
import { TRANSFORMS_ALONE } from '../../godot/scene/multiMesh';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter';
import { MIN_SAMPLERS } from '../../shaders/template/programLimits.testkit';
import type { SpecialisedRender } from '../../shaders/spatial/packedSpecialisation';
import { specialiseSpatial } from '../../shaders/spatial/spatialBindings';
import { dropNextFeatures, textureUnitDropOf } from '../../shaders/spatial/textureUnitFit';
import { type SurfaceBuildInputs, useSpatialSurface } from './sharedSurfaces';
import * as translator from './spatialSurface';
import { GODOT_DEFAULT_SOURCE } from './surfaceShader';

vi.mock('../directionalShadow/storedDepthRead.js', () => ({
  decideStoredDepthRead: () => 'fetched',
}));

/** A render whose sun draws a soft shadow, the one feature a fit can drop from it. */
const SOFT_SUN: SpecialisedRender = {
  drawsDirectionalSoftShadows: true,
  holdsReflectionProbes: false,
  directionalLights: [],
};

function inputs(isShareable: boolean): SurfaceBuildInputs {
  return {
    gl: {} as THREE.WebGLRenderer,
    resource: {},
    translator: {
      module: translator,
      options: { decoders: {} },
      sampling: projectSampling(null),
      globals: undefined,
    },
    shader: translator.surfaceShaderOf(GODOT_DEFAULT_SOURCE),
    options: {
      roughnessLimiter: projectRoughnessLimiter(null),
      quality: { decalsUseMipmaps: true, projectorsUseMipmaps: true, usesLightmapBicubicFilter: true },
      projectorFilter: godotTextureFilterState(projectLightProjectorFilter(null)),
    },
    materialValues: undefined,
    isShareable,
  };
}

function compiled(surface: ReturnType<typeof useSpatialSurface>) {
  if (!surface || !('spatial' in surface)) throw new Error(surface?.refusal ?? 'missing surface');
  return surface.spatial;
}

const settle = () => act(async () => Promise.resolve());

describe('useSpatialSurface', () => {
  it.each([true, false])(
    'keeps light specialisations live across an effect replay (shared %s)',
    async (shared) => {
      const input = inputs(shared);
      const view = renderHook(() => useSpatialSurface(input), { wrapper: StrictMode });
      const spatial = compiled(view.result.current);
      const material = spatial.material;
      const dispose = vi.fn();
      material.addEventListener('dispose', dispose);
      await settle();
      const render = {
        directionalLights: [],
        drawsDirectionalSoftShadows: false,
        holdsReflectionProbes: false,
      };
      specialiseSpatial(spatial, render);
      const version = material.version;
      specialiseSpatial(spatial, { ...render, pairedLights: { hasSoftShadows: true, hasProjector: false } });
      expect(material.version).toBeGreaterThan(version);
      expect(dispose).not.toHaveBeenCalled();
      view.unmount();
      await settle();
      expect(dispose).toHaveBeenCalledTimes(1);
    }
  );

  it('keeps the same build across equivalent inputs and releases it on an include edit', async () => {
    const input = inputs(true);
    const view = renderHook(useSpatialSurface, { initialProps: input });
    const first = compiled(view.result.current);
    const dispose = vi.fn();
    first.material.addEventListener('dispose', dispose);
    view.rerender({ ...input, options: { ...input.options } });
    await settle();
    expect(compiled(view.result.current)).toBe(first);
    expect(dispose).not.toHaveBeenCalled();
    const loader = input.translator!;
    view.rerender({ ...input, translator: { ...loader, options: { ...loader.options } } });
    await settle();
    expect(compiled(view.result.current)).not.toBe(first);
    expect(dispose).toHaveBeenCalledTimes(1);
    view.unmount();
    await settle();
  });

  it.each([
    ['skinned', { skinned: true }],
    ['blend-shape', { blendShapes: true }],
    ['MultiMesh', { multiMesh: TRANSFORMS_ALONE }],
  ] as const)(
    'drops no feature of a static surface when a %s surface of the same material passes the limit',
    async (_kind, drawOptions) => {
      const input = inputs(true);
      const staticDraw = renderHook(useSpatialSurface, { initialProps: input });
      const ownSamplersDraw = renderHook(useSpatialSurface, {
        initialProps: { ...input, options: { ...input.options, ...drawOptions } },
      });
      const staticSpatial = compiled(staticDraw.result.current);
      const ownSamplersSpatial = compiled(ownSamplersDraw.result.current);
      specialiseSpatial(staticSpatial, SOFT_SUN);
      specialiseSpatial(ownSamplersSpatial, SOFT_SUN);

      dropNextFeatures(ownSamplersSpatial, MIN_SAMPLERS + 1, MIN_SAMPLERS);
      [staticDraw, ownSamplersDraw].forEach((view) => view.unmount());
      await settle();

      expect(textureUnitDropOf(ownSamplersSpatial)).not.toBeNull();
      expect(textureUnitDropOf(staticSpatial)).toBeNull();
    }
  );

  it('shares a build between surfaces of one material values object, and splits on another', async () => {
    const input = { ...inputs(true), materialValues: {} };
    const first = renderHook(useSpatialSurface, { initialProps: input });
    const second = renderHook(useSpatialSurface, { initialProps: input });
    const third = renderHook(useSpatialSurface, { initialProps: { ...input, materialValues: {} } });
    expect(compiled(second.result.current)).toBe(compiled(first.result.current));
    expect(compiled(third.result.current)).not.toBe(compiled(first.result.current));
    [first, second, third].forEach((view) => view.unmount());
    await settle();
  });

  it('drops a refused shader when the file becomes valid', async () => {
    const input = inputs(true);
    const broken: SurfaceBuildInputs = {
      ...input,
      resource: {},
      shader: { ...input.shader!, code: 'shader_type spatial; void fragment(' },
    };
    const view = renderHook(useSpatialSurface, { initialProps: broken });
    expect(view.result.current).toHaveProperty('refusal');
    view.rerender(input);
    await settle();
    expect(view.result.current).toHaveProperty('spatial');
    view.unmount();
    await settle();
  });

  it('builds nothing while waiting for the translator or shader', () => {
    const input = inputs(true);
    const initialProps: SurfaceBuildInputs = { ...input, translator: null };
    const view = renderHook(useSpatialSurface, { initialProps });
    expect(view.result.current).toBeNull();
    view.rerender({ ...input, shader: null });
    expect(view.result.current).toBeNull();
    view.unmount();
  });
});
