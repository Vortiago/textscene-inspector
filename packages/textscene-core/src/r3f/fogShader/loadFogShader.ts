import { memoisedImport } from '../../resources/memoisedImport.js';

/** The fog shader translator and the density maps it fills, loaded once a FogVolume asks for fog. */
export const loadFogShader = memoisedImport(() => import('./fogShader.js'));

export type FogShaderModule = Awaited<ReturnType<typeof loadFogShader>>;
