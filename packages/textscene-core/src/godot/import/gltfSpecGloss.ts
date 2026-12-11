import { clamp, CMP_EPSILON, isZeroApprox, lerpf, type Rgba } from '../math/math';
import { byteOf, channelOf } from '../project/image';
import { linearChannelToSRGBF32, sRGBChannelToLinearF32 } from '../math/colorTransfer';

const f = Math.fround;
const dielectric = f(0.04);
const oneMinusDielectric = f(1 - dielectric);

interface Pixels {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

// gltf_document.cpp:5857-5867
export function solveMetallic(diffuse: number, specular: number, oneMinusStrength: number): number {
  if (f(specular) <= dielectric) return 0;
  const b = f(f(f(f(diffuse * oneMinusStrength) / oneMinusDielectric) + specular) - 2 * dielectric);
  const c = f(dielectric - specular);
  const discriminant = f(f(b * b) - f(4 * dielectric * c));
  return clamp(f(f(-b + f(Math.sqrt(discriminant))) / (2 * dielectric)), 0, 1);
}

// gltf_document.h:205-207
function brightness({ r, g, b }: Rgba): number {
  const red = f(f(0.299) * f(r * r));
  const green = f(f(0.587) * f(g * g));
  const blue = f(f(0.114) * f(b * b));
  return f(Math.sqrt(f(f(red + green) + blue)));
}

// gltf_document.cpp:3232-3248
export function specGlossToMetalBaseColor(specular: Rgba, diffuse: Rgba, base: Rgba): number {
  const oneMinusStrength = f(1 - Math.max(specular.r, specular.g, specular.b));
  const metallic = solveMetallic(brightness(diffuse), brightness(specular), oneMinusStrength);
  const oneMinusMetallic = f(1 - metallic);
  const diffuseScale = f(f(oneMinusStrength / oneMinusDielectric) / Math.max(oneMinusMetallic, CMP_EPSILON));
  const specularOffset = f(dielectric * oneMinusMetallic);
  const specularScale = f(1 / Math.max(metallic, CMP_EPSILON));
  const weight = f(metallic * metallic);
  function channel(d: number, s: number): number {
    return clamp(lerpf(f(d * diffuseScale), f(f(s - specularOffset) * specularScale), weight), 0, 1);
  }
  base.r = channel(diffuse.r, specular.r);
  base.g = channel(diffuse.g, specular.g);
  base.b = channel(diffuse.b, specular.b);
  base.a = diffuse.a;
  return metallic;
}

const linearBytes = Float32Array.from({ length: 256 }, (_, byte) => sRGBChannelToLinearF32(channelOf(byte)));

// gltf_document.cpp:3181-3229
export function specGlossToRoughMetal(
  diffuse: Pixels,
  specular: Pixels,
  factor: Rgba,
  gloss: number,
  grayscale = false
) {
  const { width, height, data } = specular;
  const pixels = scaleLanczos(diffuse, width, height);
  const albedo = new Uint8Array(pixels.length);
  const roughMetal = new Uint8Array(pixels.length);
  const d = { r: 0, g: 0, b: 0, a: 1 };
  const s = { ...d };
  const base = { ...d };
  let hasMetal = false;
  let hasRoughness = false;
  for (let i = 0; i < data.length; i += 4) {
    d.r = linearBytes[pixels[i]!]!;
    d.g = linearBytes[pixels[i + 1]!]!;
    d.b = linearBytes[pixels[i + 2]!]!;
    s.r = f(linearBytes[data[i]!]! * factor.r);
    s.g = f(linearBytes[data[i + 1]!]! * factor.g);
    s.b = f(linearBytes[data[i + 2]!]! * factor.b);
    const metal = specGlossToMetalBaseColor(s, d, base);
    hasMetal ||= !isZeroApprox(metal);
    hasRoughness ||= data[i + 3] !== 255;
    // image.cpp:3556-3563
    if (grayscale) base.r = base.g = base.b = Math.max(base.r, base.g, base.b);
    albedo[i] = byteOf(linearChannelToSRGBF32(base.r));
    albedo[i + 1] = byteOf(linearChannelToSRGBF32(base.g));
    albedo[i + 2] = byteOf(linearChannelToSRGBF32(base.b));
    albedo[i + 3] = pixels[i + 3]!;
    roughMetal[i] = 255;
    roughMetal[i + 1] = byteOf(f(1 - f(channelOf(data[i + 3]!) * gloss)));
    roughMetal[i + 2] = byteOf(metal);
    roughMetal[i + 3] = 255;
  }
  return { albedo, roughMetal, hasMetal, hasRoughness };
}

function sinc(x: number): number {
  const angle = f(Math.PI * x);
  return angle === 0 ? 1 : f(f(Math.sin(angle)) / angle);
}

// image.cpp:1099-1204
function lanczosKernel(length: number, target: number, position: number) {
  const scale = f(length / target);
  const support = Math.max(scale, 1);
  const radius = Math.trunc(3 * support);
  const center = f((position + 0.5) * scale);
  const start = Math.max(0, Math.trunc(center) - radius + 1);
  const end = Math.min(length - 1, Math.trunc(center) + radius);
  const weights = new Float32Array(end - start + 1);
  let sum = 0;
  for (let sample = start; sample <= end; sample++) {
    const x = f((sample + 0.5 - center) / support);
    const weight = Math.abs(x) >= 3 ? 0 : f(sinc(x) * sinc(f(x / 3)));
    weights[sample - start] = weight;
    sum = f(sum + weight);
  }
  return { start, weights, sum };
}

function filterPixel(
  input: Pixels['data'] | Float32Array,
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

export function scaleLanczos(source: Pixels, width: number, height: number): Pixels['data'] {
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
