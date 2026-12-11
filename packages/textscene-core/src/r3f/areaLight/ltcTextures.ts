import * as THREE from 'three';
import { toHalfFloatTexels } from '../../resources/textures/halfFloatTexels.js';
import { ltcTables } from '../../godot/rendering/lights/ltc.js';
import { LTC_SIZE } from '../../godot/rendering/lights/ltcSize.js';
import { releasedOnUnmount } from '../sharedTexture.js';

/** Godot's two LTC tables, `ltc_lut1` and `ltc_lut2`, in one texel type. */
export interface LtcPair {
  readonly lut1: THREE.DataTexture;
  readonly lut2: THREE.DataTexture;
}

/** Each table at float precision, and at half for a GPU that filters no float texture. */
export interface LtcTextures {
  readonly float: LtcPair;
  readonly half: LtcPair;
}

/**
 * Godot samples each table linearly and clamped, with no mipmaps
 * (4.7.2: `render_forward_clustered.cpp:3355,3364`).
 */
function ltcTexture(data: Float32Array | Uint16Array, type: THREE.TextureDataType): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    data,
    LTC_SIZE,
    LTC_SIZE,
    THREE.RGBAFormat,
    type,
    THREE.UVMapping,
    THREE.ClampToEdgeWrapping,
    THREE.ClampToEdgeWrapping,
    THREE.LinearFilter,
    THREE.LinearFilter
  );
  texture.needsUpdate = true;
  return releasedOnUnmount(texture);
}

/** Written only by `ltcTextures`, once: a new canvas decodes and uploads nothing again. */
let godotLtcTextures: LtcTextures | undefined;

/** Godot's tables as textures, built on the first call. */
export function ltcTextures(): LtcTextures {
  if (godotLtcTextures) return godotLtcTextures;
  const { lut1, lut2 } = ltcTables();
  godotLtcTextures = {
    float: { lut1: ltcTexture(lut1, THREE.FloatType), lut2: ltcTexture(lut2, THREE.FloatType) },
    half: {
      lut1: ltcTexture(toHalfFloatTexels(lut1), THREE.HalfFloatType),
      lut2: ltcTexture(toHalfFloatTexels(lut2), THREE.HalfFloatType),
    },
  };
  return godotLtcTextures;
}
