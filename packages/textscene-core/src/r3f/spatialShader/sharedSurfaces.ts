import { useEffect, useMemo } from 'react';
import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import type { ShaderTranslator } from '../shaderTranslator/useShaderTranslator';
import type { SpatialSurface, SurfaceOptions } from './spatialSurface';
import type { SurfaceShader } from './surfaceShader';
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
  /** False for a surface that binds its own instance's values to its material, which builds its own. */
  readonly isShareable: boolean;
}

const NO_GLOBALS = {};

/** Written only through `useSpatialSurface`: each translator module's shared builds. */
const buildsOf = perObject(
  (module: SurfaceModule) =>
    new SharedBuilds<SpatialSurface>((surface) => {
      if ('spatial' in surface) module.disposeSpatial(surface.spatial);
    })
);

/** The surface `inputs` build, shared with every surface of the same resource and options while it mounts. */
export function useSpatialSurface(inputs: SurfaceBuildInputs): SpatialSurface | null {
  const { gl, translator, shader, resource, options, isShareable } = inputs;
  const key = useMemo(() => {
    if (!translator || !isShareable) return null;
    // A new include revision changes the kept options. JSON cannot distinguish two include readers.
    const owners = [gl, resource, translator.options, translator.globals ?? NO_GLOBALS];
    return { owners, text: JSON.stringify([translator.sampling, options]) };
  }, [gl, translator, resource, options, isShareable]);
  const surface = useMemo(() => {
    if (!translator || !shader) return null;
    const build = () =>
      translator.module.spatialSurfaceOf(gl, shader, {
        ...translator.options,
        sampling: translator.sampling,
        globals: translator.globals,
        ...options,
      });
    return key ? buildsOf(translator.module).get(key.owners, key.text, build) : build();
  }, [gl, translator, shader, options, key]);
  const module = translator?.module ?? null;
  useEffect(() => {
    if (!module || !surface) return;
    if (key) return buildsOf(module).hold(key.owners, key.text, surface);
    return () => {
      if ('spatial' in surface) module.disposeSpatial(surface.spatial);
    };
  }, [module, surface, key]);
  return surface;
}
