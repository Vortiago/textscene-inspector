/**
 * Godot's glow blur on the CPU, `copy.glsl`'s `MODE_GAUSSIAN_BLUR` with `MODE_GLOW` read line by line
 * (`copy.glsl:96-204`), as the gate's answer for what the lowered passes must store.
 */

const KERNEL = [0.2024, 0.179, 0.124, 0.0672, 0.0285];
const LUMA = [0.299, 0.587, 0.114];

/** Bilinear `textureLod(..., 0)` of an RGBA float image with clamp to edge, `uv` in [0, 1]. */
function sample({ width, height, pixels }, u, v) {
  const x = u * width - 0.5;
  const y = v * height - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const [fx, fy] = [x - x0, y - y0];
  const texel = (tx, ty) => {
    const cx = Math.min(Math.max(tx, 0), width - 1);
    const cy = Math.min(Math.max(ty, 0), height - 1);
    return pixels.slice((cy * width + cx) * 4, (cy * width + cx) * 4 + 4);
  };
  const [a, b, c, d] = [texel(x0, y0), texel(x0 + 1, y0), texel(x0, y0 + 1), texel(x0 + 1, y0 + 1)];
  return a.map((_, i) => (a[i] * (1 - fx) + b[i] * fx) * (1 - fy) + (c[i] * (1 - fx) + d[i] * fx) * fy);
}

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
const smoothstep = (edge0, edge1, x) => {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** The cache entry at column `cx`, row `cy` of the 16 by 16 block of group `(gx, gy)`. */
function cacheEntry(source, [width, height], gx, gy, cx, cy, firstPass) {
  const lx = Math.floor(cx / 2);
  const ly = Math.floor(cy / 2);
  const baseU = clamp((gx * 8 + 2 * lx - 3.5) / width, 0.5 / width, 1 - 1.5 / width);
  const baseV = clamp((gy * 8 + 2 * ly - 3.5) / height, 0.5 / height, 1 - 1.5 / height);
  const value = sample(source, baseU + (cx % 2) / width, baseV + (cy % 2) / height);
  if (!firstPass) return value;
  const scale = 1 + LUMA.reduce((sum, w, i) => sum + value[i] * w, 0) / Math.max(firstPass.luminanceCap, 6);
  return value.map((lane) => lane / scale);
}

/** Every texel of the level `size` wide, blurred from `source`, as a flat RGBA array. */
export function glowLevel(source, size, { strength, firstPass }) {
  const [width, height] = size;
  const out = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const [gx, gy, lx, ly] = [Math.floor(x / 8), Math.floor(y / 8), x % 8, y % 8];
      let color = [0, 0, 0, 0];
      for (let j = -4; j <= 4; j += 1)
        for (let k = -4; k <= 4; k += 1) {
          const entry = cacheEntry(source, size, gx, gy, lx + 4 + k, ly + 4 + j, firstPass);
          const weight = KERNEL[Math.abs(j)] * KERNEL[Math.abs(k)];
          color = color.map((lane, i) => lane + entry[i] * weight);
        }
      if (firstPass) {
        const undo =
          1 - LUMA.reduce((sum, w, i) => sum + color[i] * w, 0) / Math.max(firstPass.luminanceCap, 6);
        color = color.map((lane) => lane / undo);
      }
      color = color.map((lane) => lane * strength);
      if (firstPass) {
        color = color.map((lane) => lane * firstPass.exposure);
        const luminance = Math.max(color[0], color[1], color[2]);
        const { hdrBleedThreshold: threshold, hdrBleedScale: scale, bloom, luminanceCap: cap } = firstPass;
        const feedback = Math.max(smoothstep(threshold, threshold + scale, luminance), bloom);
        color = color.map((lane) => Math.min(lane * feedback, cap));
      }
      out.set(color, (y * width + x) * 4);
    }
  return out;
}
