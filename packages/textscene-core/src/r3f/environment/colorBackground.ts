import * as THREE from 'three';
import { sRGBToLinearRGB } from '../../utils/colorSpace';
import type { Rgba } from '../../godot/math/math';

type SrgbColor = Pick<Rgba, 'r' | 'g' | 'b'>;
type LinearRgb = [number, number, number];

/**
 * A 1x1 texture of the sRGB clear `color`, which already carries the background energy, linearised
 * once. A flat texture, not a cube: three draws it as a clip-space quad, which fills the view under
 * any camera, while its cube background is a unit box that an orthographic view covers only in part.
 * The caller disposes of it.
 * @notPerFrame built once for each background factor, then cached
 */
export function clearColorTexture(color: SrgbColor): THREE.DataTexture {
  return linearTexture(sRGBToLinearRGB(color.r, color.g, color.b));
}

/** Linear float texels with no mipmaps or filtering, so a channel above 1 reaches the curve as is. */
function linearTexture([r, g, b]: LinearRgb): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Float32Array([r, g, b, 1]), 1, 1);
  texture.type = THREE.FloatType;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
