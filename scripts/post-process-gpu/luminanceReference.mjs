/**
 * Godot's luminance reduction on the CPU, `luminance_reduce.glsl` read line by line and dispatched as
 * `Luminance::luminance_reduction` does (`luminance.cpp:202-255`), as the gate's answer for the lowered passes.
 */

const BLOCK_SIZE = 8;
const shrunk = (size) => Math.max(Math.floor(size / BLOCK_SIZE), 1);

/** One dispatch: each group's average of `valueAt`, stored at the group's texel of a `dest` image. */
function reduceOnce(valueAt, [width, height], [destWidth, destHeight], finish) {
  const dest = new Float32Array(destWidth * destHeight);
  for (let gy = 0; gy * BLOCK_SIZE < height; gy += 1)
    for (let gx = 0; gx * BLOCK_SIZE < width; gx += 1) {
      if (gx >= destWidth || gy >= destHeight) continue;
      let sum = 0;
      for (let ly = 0; ly < BLOCK_SIZE; ly += 1)
        for (let lx = 0; lx < BLOCK_SIZE; lx += 1) {
          const [x, y] = [gx * BLOCK_SIZE + lx, gy * BLOCK_SIZE + ly];
          // Godot's `any(lessThan(...))` lets a group read past one edge, and that read is zero.
          if (x < width && y < height) sum += valueAt(x, y);
        }
      const rectWidth = Math.min(width - gx * BLOCK_SIZE, BLOCK_SIZE);
      const rectHeight = Math.min(height - gy * BLOCK_SIZE, BLOCK_SIZE);
      dest[gy * destWidth + gx] = finish(sum / (rectWidth * rectHeight));
    }
  return dest;
}

/** The chain's images after one reduction of the RGBA `source`, each with its width, the last one the new luminance. */
export function reduceLuminance(
  { width, height, pixels },
  previous,
  { minLuminance, maxLuminance, adjust, isSet }
) {
  const levels = [];
  let size = [width, height];
  let valueAt = (x, y) => Math.max(...pixels.slice((y * width + x) * 4, (y * width + x) * 4 + 3));
  do {
    const dest = [shrunk(size[0]), shrunk(size[1])];
    const isLast = dest[0] === 1 && dest[1] === 1;
    const adapts = isLast && levels.length > 0 && !isSet;
    const finish = (avg) =>
      adapts ? Math.min(Math.max(previous + (avg - previous) * adjust, minLuminance), maxLuminance) : avg;
    const image = reduceOnce(valueAt, size, dest, finish);
    levels.push({ width: dest[0], values: Array.from(image) });
    valueAt = (x, y) => image[y * dest[0] + x];
    size = dest;
  } while (size[0] > 1 || size[1] > 1);
  return levels;
}
