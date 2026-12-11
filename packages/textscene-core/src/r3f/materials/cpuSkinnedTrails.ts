import { createContext } from 'react';
import { perObject } from '@textscene/utils/perObject';
import type { BaseMaterialProperties } from '../../resources/materials/material/types';
import type { SurfaceShaderSource } from '../spatialShader/surfaceShader';

/** Whether the mesh below is a trail the CPU already skinned to its sections (`skinTrails.ts`). */
export const CpuSkinnedTrailsContext = createContext(false);

const withoutTrails = perObject((source: { readonly baseMaterial: BaseMaterialProperties }) => {
  const { baseMaterial } = source;
  return {
    baseMaterial: {
      ...baseMaterial,
      properties: { ...baseMaterial.properties, use_particle_trails: 'false' },
    },
  };
});

/** `source` for a trail skinned on the CPU, not as `scene_forward_clustered.glsl:266-303`. */
export function cpuSkinnedTrailSource(source: SurfaceShaderSource): SurfaceShaderSource {
  return 'baseMaterial' in source ? withoutTrails(source) : source;
}
