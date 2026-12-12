import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { AreaLightTextures } from '../../shaders/spatial/areaLights.js';
import { areaLightAtlasTexture } from './areaLightAtlas.js';
import { loadedLtcTextures } from './useLtcTexturesSettled.js';
import type { LtcTextures } from './ltcTextures.js';

/** The float tables only where the GPU filters float textures linearly (r187 `WebGLLights.js:471-485`). */
const texturesOf = perObject((gl: THREE.WebGLRenderer) =>
  perObject((tables: LtcTextures): AreaLightTextures => {
    const pair = gl.extensions.has('OES_texture_float_linear') ? tables.float : tables.half;
    return { atlas: areaLightAtlasTexture(), lut1: pair.lut1, lut2: pair.lut2 };
  })
);

/**
 * The textures the area lights of a render on `gl` read, null while Godot's LTC tables have not loaded.
 * @perFrame
 */
export function shownAreaLightTextures(gl: THREE.WebGLRenderer): AreaLightTextures | null {
  const tables = loadedLtcTextures();
  return tables ? texturesOf(gl)(tables) : null;
}
