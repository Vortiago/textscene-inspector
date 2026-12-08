import { acosClamped, clamp } from '../../godot/math/math.js';
import type { GodotImage } from './godotImage.js';

const RGBA = 4;

/**
 * `image` as dual paraboloids at its own size, sampled linearly and clamped (`copy_to_fb.glsl:130-158`).
 * @perFrame
 * @notPerFrame an atlas converts a panorama once for each repack
 */
export function panoramaToDualParaboloid(image: GodotImage): GodotImage {
  const { width, height } = image;
  const data = new Uint8Array(width * height * RGBA);
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const [u, v] = panoramaUv((column + 0.5) / width, (row + 0.5) / height);
      sampleLinear(image, u, v, data, (row * width + column) * RGBA);
    }
  }
  return { width, height, data };
}

/** The panorama coordinate that the paraboloid coordinate `u, v` shows (`copy_to_fb.glsl:136-157`). */
function panoramaUv(u: number, v: number): [number, number] {
  const sideIndex = Math.floor(v * 2);
  const side = sideIndex * 2 - 1;
  const x = u * 2 - 1;
  const y = (v * 2 - sideIndex) * 2 - 1;
  const z = 0.5 - 0.5 * (x * x + y * y);
  const length = Math.hypot(x, y, z);
  const [nx, ny, nz] = [(-side * x) / length, (-side * y) / length, (-side * z) / length];
  let s = Math.atan2(nx, nz);
  if (s < 0) s += Math.PI * 2;
  const panoramaU = s / (Math.PI * 2);
  const panoramaV = acosClamped(ny) / Math.PI;
  return side < 0 ? [1 - panoramaU, 1 - panoramaV] : [panoramaU, panoramaV];
}

/** Writes the bilinear sample of `image` at `u, v`, clamped to its edge, into `out` at `offset`. */
function sampleLinear(image: GodotImage, u: number, v: number, out: Uint8Array, offset: number): void {
  const { width, height, data } = image;
  const x = u * width - 0.5;
  const y = v * height - 0.5;
  const left = Math.floor(x);
  const top = Math.floor(y);
  const across = x - left;
  const down = y - top;
  const x0 = clamp(left, 0, width - 1);
  const x1 = clamp(left + 1, 0, width - 1);
  const y0 = clamp(top, 0, height - 1);
  const y1 = clamp(top + 1, 0, height - 1);
  for (let channel = 0; channel < RGBA; channel++) {
    const at = (column: number, row: number) => data[(row * width + column) * RGBA + channel]!;
    const upper = at(x0, y0) + (at(x1, y0) - at(x0, y0)) * across;
    const lower = at(x0, y1) + (at(x1, y1) - at(x0, y1)) * across;
    out[offset + channel] = Math.round(upper + (lower - upper) * down);
  }
}
