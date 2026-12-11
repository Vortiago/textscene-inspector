import type * as THREE from 'three';
import { hasChangingBacking } from '../../resources/textures/textureView';
import type { ProgramInjection } from '../materialProgramInputs';
import { rewrittenShader, rewrittenThroughChunks } from '../shaderPatch/chunkPatch';

const FLOWMAP_SAMPLE = /(texture2D\(\s*anisotropyMap,\s*vAnisotropyMapUv\s*\))\.rgb/g;
const READ_FLOWMAP_ALPHA: ProgramInjection = {
  cacheKey: 'godot-flowmap-alpha',
  onBeforeCompile(shader) {
    shader.fragmentShader = rewrittenThroughChunks(shader.fragmentShader, (source) =>
      rewrittenShader(source, FLOWMAP_SAMPLE, (_, sample) => sample + '.rga')
    );
  },
};

/** Godot reads strength from alpha (material.cpp:1932). A moving map keeps each frame's native channels. */
export function animatedFlowmapInjection(state: {
  anisotropy?: number;
  anisotropyMap?: THREE.Texture | null;
}): ProgramInjection | undefined {
  return state.anisotropy && state.anisotropyMap && hasChangingBacking(state.anisotropyMap)
    ? READ_FLOWMAP_ALPHA
    : undefined;
}
