import { clamp, CMP_EPSILON, isZeroApprox, lerpf, type Rgba } from '../math/math';
import { isGreyscaleSource } from './imageSourceFormat';
import type { DecodedTextureFormat } from './textureImport';
import { scaleLanczos, type RgbaPixels } from '../project/imageLanczos';
import { byteOf, channelOf } from '../project/image';
import { linearChannelToSRGBF32, sRGBChannelToLinearF32 } from '../math/colorTransfer';

const f = Math.fround;
const dielectric = f(0.04);
const oneMinusDielectric = f(1 - dielectric);

// gltf_document.cpp:5857-5867
function solveMetallic(diffuse: number, specular: number, oneMinusStrength: number): number {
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
function specGlossToMetalBaseColor(specular: Rgba, diffuse: Rgba, base: Rgba): number {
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
  return metallic;
}

const linearBytes = Float32Array.from({ length: 256 }, (_, byte) => sRGBChannelToLinearF32(channelOf(byte)));

// gltf_document.cpp:3181-3229
export function specGlossToRoughMetal(
  diffuse: RgbaPixels,
  specular: RgbaPixels,
  factor: Rgba,
  gloss: number,
  format: DecodedTextureFormat = 'RGBA8'
) {
  const { width, height, data } = specular;
  const isGreyscale = isGreyscaleSource(format);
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
    if (isGreyscale) base.r = base.g = base.b = Math.max(base.r, base.g, base.b);
    albedo[i] = byteOf(linearChannelToSRGBF32(base.r));
    albedo[i + 1] = byteOf(linearChannelToSRGBF32(base.g));
    albedo[i + 2] = format === 'RedGreen' ? 0 : byteOf(linearChannelToSRGBF32(base.b));
    albedo[i + 3] = pixels[i + 3]!;
    roughMetal[i] = 255;
    roughMetal[i + 1] = byteOf(f(1 - f(channelOf(data[i + 3]!) * gloss)));
    roughMetal[i + 2] = byteOf(metal);
    roughMetal[i + 3] = 255;
  }
  return { albedo, roughMetal, hasMetal, hasRoughness };
}
