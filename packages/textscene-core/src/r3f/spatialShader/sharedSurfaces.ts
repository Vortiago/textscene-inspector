import { useMemo } from 'react';
import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import type { ShaderTranslator } from '../shaderTranslator/useShaderTranslator';
import type { SpatialSurface, SurfaceOptions } from './spatialSurface';
import type { SurfaceShader } from './surfaceShader';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { SharedBuilds } from './sharedBuilds';

type SurfaceModule = typeof import('./spatialSurface');

/** What one surface's build reads, beside its translator and its shader. */
export interface SurfaceBuildInputs {
  readonly gl: THREE.WebGLRenderer;
  readonly translator: ShaderTranslator<SurfaceModule> | null;
  readonly shader: SurfaceShader | null;
  /** The material resource the shader comes from: equal resources share a build. */
  readonly resource: object;
  readonly options: Omit<SurfaceOptions, keyof ProjectShaderOptions | 'sampling' | 'globals'>;
  /** The parameters the material resource holds beside its properties: equal objects share a build. */
  readonly materialValues: object | undefined;
  /** False for a surface that binds its own instance's values to its material, which builds its own. */
  readonly isShareable: boolean;
}

const NO_GLOBALS = {};
const NO_VALUES = {};

/** Written only through `useSpatialSurface`: each translator module's shared builds. */
const buildsOf = perObject(
  (module: SurfaceModule) =>
    new SharedBuilds<SpatialSurface>((surface) => {
      if ('spatial' in surface) module.disposeSpatial(surface.spatial);
    })
);

/** The surface `inputs` build, shared with every surface of the same resource and options while it mounts. */
export function useSpatialSurface(inputs: SurfaceBuildInputs): SpatialSurface | null {
  const { gl, translator, shader, resource, options, materialValues, isShareable } = inputs;
  const surface = useMemo(() => {
    if (!translator || !shader) return null;
    // Each include revision owns new options. JSON cannot distinguish two include readers.
    const owners = isShareable
      ? [gl, resource, materialValues ?? NO_VALUES, translator.options, translator.globals ?? NO_GLOBALS]
      : null;
    const text = owners ? JSON.stringify([translator.sampling, options]) : '';
    const build = () =>
      translator.module.spatialSurfaceOf(gl, shader, {
        ...translator.options,
        sampling: translator.sampling,
        globals: translator.globals,
        ...options,
      });
    return buildsOf(translator.module).get(owners, text, build);
  }, [gl, translator, shader, options, resource, materialValues, isShareable]);
  // Disposal detaches the material's specialisation readers, so an effect replay must keep the build.
  useDisposeOnRelease(surface);
  return surface?.built ?? null;
}
