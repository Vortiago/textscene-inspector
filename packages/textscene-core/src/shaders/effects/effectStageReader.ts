import type * as THREE from 'three';

type Targets = THREE.WebGLRenderTarget | readonly THREE.WebGLRenderTarget[];
export interface EffectStageReader {
  (renderer: THREE.WebGLRenderer, name: string, targets: Targets): void;
  shadowMaps?(renderer: THREE.WebGLRenderer, directional: boolean, positional: boolean): void;
}

let active: EffectStageReader | null = null;

/**
 * Only an explicit request loads and installs the synchronous readback.
 * @perFrame
 */
export function effectStageReader(): EffectStageReader | null {
  return active;
}

export function installEffectStageReader(read: EffectStageReader): () => void {
  active = read;
  return () => {
    if (active === read) active = null;
  };
}
