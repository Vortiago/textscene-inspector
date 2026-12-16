import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { Texture } from 'three';
import type { ShaderGlobalsState } from '../../shaders/uniforms/shaderGlobalsState';
import type { TranspiledUniform } from '../../shaders/uniforms/transpiledUniform';
import { identityKey } from '../../utils/identityKey';
import { useShaderGlobals } from './ShaderGlobalsScope';

const isTexture = (value: unknown): value is Texture =>
  (value as Partial<Texture> | null)?.isTexture === true;

/** @canonical Resolve a global sampler override before its project default (material_storage.cpp:895-925). */
export function globalTextureOf(state: ShaderGlobalsState, name: string): Texture | null {
  const override = state.overrides.get(name);
  return isTexture(override) ? override : (state.textures.get(name) ?? null);
}

const textureKey = (state: ShaderGlobalsState, name: string): string => {
  const texture = globalTextureOf(state, name);
  return texture ? `${identityKey(texture)}` : '';
};

/** Changes when a global of `names` reads another texture (`material_storage.cpp:1688`). */
export function useGlobalTexturesKey(state: ShaderGlobalsState | null, names: readonly string[]): string {
  const subscribe = useCallback((changed: () => void) => state?.subscribe(changed) ?? (() => {}), [state]);
  const key = useCallback(
    () => (state ? names.map((name) => textureKey(state, name)).join(',') : ''),
    [state, names]
  );
  return useSyncExternalStore(subscribe, key, key);
}

/** @canonical Track the effective global textures read by a retained shader pass. */
export function useGlobalSamplerKey(parameters: ReadonlyMap<string, TranspiledUniform> | undefined): string {
  const state = useShaderGlobals();
  const names = useMemo(() => {
    const names: string[] = [];
    if (parameters)
      for (const [name, parameter] of parameters)
        if (parameter.declaration.scope === 'global' && parameter.textureNodes) names.push(name);
    return names;
  }, [parameters]);
  return useGlobalTexturesKey(names.length ? state : null, names);
}
