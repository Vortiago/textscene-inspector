const f = Math.fround;

export interface RgbaPixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

function sinc(x: number): number {
  const angle = f(f(Math.PI) * x);
  return angle === 0 ? 1 : f(f(Math.sin(angle)) / angle);
}

// image.cpp:1099-1204
function lanczosKernel(length: number, target: number, position: number) {
  const scale = f(length / target);
  const support = Math.max(scale, 1);
  const radius = Math.trunc(f(3 * support));
  const center = f((position + 0.5) * scale);
  const start = Math.max(0, Math.trunc(center) - radius + 1);
  const end = Math.min(length - 1, Math.trunc(center) + radius);
  const weights = new Float32Array(end - start + 1);
  let sum = 0;
  for (let sample = start; sample <= end; sample++) {
    const x = f(f(f(sample + 0.5) - center) / support);
    const weight = Math.abs(x) >= 3 ? 0 : f(sinc(x) * sinc(f(x / 3)));
    weights[sample - start] = weight;
    sum = f(sum + weight);
  }
  return { start, weights, sum };
}

function filterPixel(
  input: RgbaPixels['data'] | Float32Array,
  row: number,
  kernel: ReturnType<typeof lanczosKernel>,
  output: Float32Array | Uint8ClampedArray,
  offset: number
) {
  let red = 0,
    green = 0,
    blue = 0,
    alpha = 0;
  let pixel = row + kernel.start * 4;
  for (const weight of kernel.weights) {
    red = f(red + f(input[pixel]! * weight));
    green = f(green + f(input[pixel + 1]! * weight));
    blue = f(blue + f(input[pixel + 2]! * weight));
    alpha = f(alpha + f(input[pixel + 3]! * weight));
    pixel += 4;
  }
  output[offset] = f(red / kernel.sum);
  output[offset + 1] = f(green / kernel.sum);
  output[offset + 2] = f(blue / kernel.sum);
  output[offset + 3] = f(alpha / kernel.sum);
}

/** @canonical Resize decoded RGBA texels with Godot’s Lanczos filter */
export function scaleLanczos(source: RgbaPixels, width: number, height: number): RgbaPixels['data'] {
  if (source.width === width && source.height === height) return source.data;
  // One column holds the horizontal pass even when a tall image resizes to a wide one.
  const column = new Float32Array(source.height * 4);
  const vertical = Array.from({ length: height }, (_, y) => lanczosKernel(source.height, height, y));
  const output = new Uint8ClampedArray(width * height * 4);
  for (let x = 0; x < width; x++) {
    const horizontal = lanczosKernel(source.width, width, x);
    for (let y = 0; y < source.height; y++)
      filterPixel(source.data, y * source.width * 4, horizontal, column, y * 4);
    for (let y = 0; y < height; y++) filterPixel(column, 0, vertical[y]!, output, (y * width + x) * 4);
  }
  return output;
}
