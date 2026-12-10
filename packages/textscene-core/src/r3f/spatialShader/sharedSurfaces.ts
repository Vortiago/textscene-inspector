import { useEffect, useMemo } from 'react';
import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { ProjectShaderOptions } from '../../shaders/rendererShaderOptions';
import type { ShaderTranslator } from '../shaderTranslator/useShaderTranslator';
import type { SpatialSurface, SurfaceOptions } from './spatialSurface';
import type { SurfaceShader } from './surfaceShader';

interface Shared<T> {
  readonly built: T;
  holders: number;
}

type Owners = readonly object[];

/**
 * One build for each chain of owners, by identity, and text of options, as Godot keeps one per material.
 * @canonical Share one translated material between the surfaces of one material resource
 */
export class SharedBuilds<T> {
  /** Written only by `get` and `hold`: an entry goes when its last holder lets go. */
  private readonly roots = new WeakMap<object, unknown>();

  constructor(private readonly dispose: (built: T) => void) {}

  /** The build for `owners` and `options`, built by `build` when there is none. */
  get(owners: Owners, options: string, build: () => T): T {
    const shared = this.buildsOf(owners);
    let entry = shared.get(options);
    if (!entry) {
      entry = { built: build(), holders: 0 };
      shared.set(options, entry);
    }
    return entry.built;
  }

  // A hold after the last release puts the build back: StrictMode runs a cleanup, then the effect again.
  /** Counts one holder of `built`, the build `get` gave, and returns its release, which disposes the last. */
  hold(owners: Owners, options: string, built: T): () => void {
    const shared = this.buildsOf(owners);
    const entry = shared.get(options) ?? { built, holders: 0 };
    shared.set(options, entry);
    entry.holders++;
    return () => {
      if (--entry.holders > 0) return;
      shared.delete(options);
      this.dispose(entry.built);
    };
  }

  private buildsOf(owners: Owners): Map<string, Shared<T>> {
    let level: WeakMap<object, unknown> = this.roots;
    for (const owner of owners.slice(0, -1)) {
      if (!level.has(owner)) level.set(owner, new WeakMap());
      level = level.get(owner) as WeakMap<object, unknown>;
    }
    const last = owners.at(-1)!;
    if (!level.has(last)) level.set(last, new Map());
    return level.get(last) as Map<string, Shared<T>>;
  }
}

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
    const { decoders, ...rendererOptions } = translator.options;
    const owners = [gl, resource, decoders, translator.globals ?? NO_GLOBALS];
    return { owners, text: JSON.stringify([rendererOptions, translator.sampling, options]) };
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
