import * as THREE from 'three';

/** A texture of `width` by `height` RGBA8 texels, given as one `[r, g, b, a]` row a texel. */
export function dataTexture({ width, height, texels }) {
  const texture = new THREE.DataTexture(Uint8Array.from(texels.flat()), width, height);
  texture.needsUpdate = true;
  return texture;
}
