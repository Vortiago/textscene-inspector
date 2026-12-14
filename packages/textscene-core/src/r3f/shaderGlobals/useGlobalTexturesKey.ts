import { useCallback, useSyncExternalStore } from 'react';
import type { Texture } from 'three';
import type { ShaderGlobalsState } from '../../shaders/uniforms/shaderGlobalsState';
import { identityKey } from '../../utils/identityKey';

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
