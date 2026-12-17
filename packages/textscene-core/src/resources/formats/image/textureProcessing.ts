/** The image slice's texture decode, which `processors/createTextureProcessor.ts` calls. */

import * as THREE from 'three';
import { readImagePixels, readbackSizeLimit, type ImagePixels } from './imagePixels';
import { readLargePng } from './readLargePng';
import { bandRows } from '../../processing/textureBands';
import { fixAlphaEdges } from '../../processing/fixAlphaEdges';
import type { MipLevel } from '../../processing/mipChain';
import { limitRoughness } from '../../processing/roughnessLimit';
import {
  invertGreen,
  invertGreyscaleGreen,
  keepRedGreen,
  premultiplyAlpha,
} from '../../processing/importTexelPasses';
import { copySampling } from '../../textures/copySampling';
import { drawnAtScale } from './scaledRaster';
import { imageSize, type ImageSize } from './imageSize';
import { asDecodedImage, decodedTexelsTexture, workerPageImageDecoder } from './pageImageDecoder';
import { texelTexture, textureMipChain } from '../../textures/texelTexture';
import { dropMipChain } from '../../textures/godotTextureFilter';
import { recordGodotFormat } from '../../textures/sourceColorSpace';
import { IMAGE_EXTENSIONS, SVG_MIME_TYPE, imageMimeType } from './extensions';
import { fileExtension } from '../../fileExtension';
import { isGreyscaleSource, type ImageSourceFormat } from '../../../godot/import/imageSourceFormat.js';
import {
  hasTranslucentTexel,
  holdsRedGreenOnly,
  textureImportFormat,
  type TextureImportOptions,
} from '../../../godot/import/textureImport.js';

/** The MIME type of the image file `path` names, the generic binary type for no image format. */
export function getMimeType(path: string): string {
  return imageMimeType(path) ?? 'application/octet-stream';
}

export function isTexturePath(path: string): boolean {
  const extension = fileExtension(path);
  return extension !== null && IMAGE_EXTENSIONS.includes(extension);
}

/**
 * How Godot imports an image file: the format its loader reads it in, null when no header names
 * one, the options of its import sidecar, and the normal map its roughness limiter reads.
 */
export interface ImageImport {
  source: ImageSourceFormat | null;
  options: TextureImportOptions;
  /** Null when the sidecar asks for no roughness limiter or its normal map did not load. */
  roughnessNormal: ImagePixels | null;
}

/** A pass over RGBA8 bytes, top row first, that returns whether any byte changed. */
type TexelPass = (data: Uint8Array, width: number, height: number) => boolean;

/** A texture after the texel passes, and its RGBA8 bytes when a pass read them. */
interface PassedTexture {
  texture: THREE.Texture;
  /** Undefined when no pass ran or the pixels could not be read. */
  texels: Uint8Array | undefined;
}

/**
 * Create a THREE.Texture from image bytes as Godot's texture importer builds it: an SVG rasterised
 * at its import scale, then the import of the decoded image.
 */
export async function createTextureFromBuffer(
  data: ArrayBuffer,
  mimeType: string,
  imported: ImageImport,
  manager?: THREE.LoadingManager
): Promise<THREE.Texture> {
  const large = mimeType === 'image/png' ? await readLargePng(data) : undefined;
  const texture = large
    ? asDecodedImage(new THREE.Texture())
    : mimeType === SVG_MIME_TYPE
      ? await decodeSvg(data, imported.options.svgScale, manager)
      : await decodeImage(data, mimeType, manager);
  // A raster decode's texels are a fresh readback, so the passes write them with no copy.
  const base = large ?? (mimeType === SVG_MIME_TYPE ? undefined : decodedTexelsOf(texture));
  texture.colorSpace = THREE.SRGBColorSpace;
  // Wrapping stays at three's clamp-to-edge default. One entry is cached
  // per path and shared, and Godot gives it two opposite defaults:
  // `BaseMaterial3D` tiles (`FLAG_USE_TEXTURE_REPEAT`) and a `CanvasItem`
  // clamps. Each consumer states its own at bind time (ADR-0044).
  return importDecodedImage(texture, imported, base);
}

/** An optional base holds the decoder's own writable bytes, in the image's row order. */
export function importDecodedImage(
  texture: THREE.Texture,
  imported: ImageImport,
  base?: MipLevel
): THREE.Texture {
  const stored = processTexels(texture, imported, base);
  if (!imported.options.mipmaps) dropMipChain(stored.texture);
  if (imported.source === null) return stored.texture;
  const format = textureImportFormat(imported.source, imported.options, () => isTranslucent(stored));
  return recordGodotFormat(stored.texture, format);
}

/**
 * Whether a texel uses alpha, read from the bytes the passes left, or read back when no pass read
 * them. A texture whose pixels cannot be read counts as translucent.
 */
function isTranslucent({ texture, texels }: PassedTexture): boolean {
  const bytes = texels ?? readImagePixels(texture.image)?.data;
  return bytes === undefined || hasTranslucentTexel(bytes);
}

/**
 * The passes in the importer's order (`resource_importer_texture.cpp:861-874`), before it builds
 * the mip chain. The alpha-border pass and the premultiply return on any format but RGBA8
 * (`core/io/image.cpp:4225`, `:4247`). A source no header names reads as RGBA8.
 */
function texelPassesFor({ source, options }: ImageImport): TexelPass[] {
  const isRgba8 = source === null || source === 'RGBA8';
  const passes: TexelPass[] = [];
  if (options.fixAlphaBorder && isRgba8) passes.push(fixAlphaEdges);
  if (options.premultAlpha && isRgba8) passes.push(premultiplyAlpha);
  if (options.invertNormalY) passes.push(isGreyscaleSource(source) ? invertGreyscaleGreen : invertGreen);
  return passes;
}

/**
 * The channels the compression drops, from each level once the chain is built
 * (`resource_importer_texture.cpp:423-431`).
 */
function compressionPassesFor(options: TextureImportOptions): TexelPass[] {
  return holdsRedGreenOnly(options) ? [keepRedGreen] : [];
}

/**
 * Whether the chain renormalises its normals: `compress/normal_map` Enable asks for it
 * (`resource_importer_texture.cpp:407-409`), and only an RGB8 or RGBA8 image honours it
 * (`core/io/image.cpp:1981-2015`).
 */
function renormalizesChain({ source, options }: ImageImport): boolean {
  return options.normalMap && !isGreyscaleSource(source);
}

/** resource_importer_texture.cpp:401-418 */
function processTexels(texture: THREE.Texture, imported: ImageImport, decoded?: MipLevel): PassedTexture {
  const passes = texelPassesFor(imported);
  const compression = compressionPassesFor(imported.options);
  const { mipmaps } = imported.options;
  if (!decoded && !mipmaps && !passes.length && !compression.length) {
    return { texture, texels: undefined };
  }
  const pixels = decoded ?? readImagePixels(texture.image);
  if (!pixels) return { texture, texels: undefined };

  const { width, height } = pixels;
  const data = decoded?.data ?? writableTexels(pixels, texture);
  let changed = false;
  for (const pass of passes) changed = pass(data, width, height) || changed;
  const base = { data, width, height };
  const levels = mipmaps ? textureMipChain(texture, base, renormalizesChain(imported)) : [base];
  if (mipmaps) limitChainRoughness(levels, imported);
  for (const level of levels) {
    for (const pass of compression) changed = pass(level.data, level.width, level.height) || changed;
  }
  // Keep a large readback for tiled upload even when the passes left every byte unchanged.
  const keepRows = height > bandRows(width) && !(texture as THREE.DataTexture).isDataTexture;
  const stored = changed || mipmaps || keepRows ? replacedByTexels(texture, levels) : texture;
  return { texture: stored, texels: data };
}

/**
 * The roughness limiter on the chain, after it is built and before the compression
 * (`resource_importer_texture.cpp:415-418`), when the sidecar names a normal map that loaded.
 */
function limitChainRoughness(levels: MipLevel[], { source, options, roughnessNormal }: ImageImport): void {
  if (!options.roughnessLimit || !roughnessNormal) return;
  limitRoughness(levels, roughnessNormal, { channel: options.roughnessLimit.channel, source });
}

/** A render worker's page draws the SVG, as a worker decodes none. */
async function decodeSvg(
  data: ArrayBuffer,
  scale: number,
  manager?: THREE.LoadingManager
): Promise<THREE.Texture> {
  const onPage = workerPageImageDecoder();
  if (!onPage) return rasterisedAt(await decodeImage(data, SVG_MIME_TYPE, manager), scale);
  const blobUrl = URL.createObjectURL(new Blob([data], { type: SVG_MIME_TYPE }));
  try {
    return decodedTexelsTexture(await onPage(blobUrl, scale));
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** The decoded image at scale 1, or when no 2D canvas is available. */
function rasterisedAt(texture: THREE.Texture, scale: number): THREE.Texture {
  const canvas = scale === 1 ? null : drawnAtScale(texture.image as CanvasImageSource, scale);
  if (!canvas) return texture;
  const rasterised = copySampling(new THREE.CanvasTexture(canvas), texture);
  rasterised.flipY = texture.flipY;
  texture.dispose();
  return rasterised;
}

/**
 * The RGBA8 pixels of image bytes, top row first, as Godot's layered importer reads its source:
 * with no alpha-border pass, which only the 2D importer runs.
 */
export async function decodeImagePixels(
  data: ArrayBuffer,
  mimeType: string,
  manager?: THREE.LoadingManager
): Promise<ImagePixels> {
  // An SVG goes through the page in a worker, which has no image element to draw it.
  const texture =
    mimeType === SVG_MIME_TYPE
      ? await decodeSvg(data, 1, manager)
      : await decodeImage(data, mimeType, manager);
  const pixels = readImagePixels(texture.image);
  texture.dispose();
  if (!pixels) throw new Error(`Failed to read the pixels of a decoded ${mimeType} image`);
  return pixels;
}

/** A raster image as an unconverted bitmap, and an SVG through an image element where there is one. */
async function decodeImage(
  data: ArrayBuffer,
  mimeType: string,
  manager?: THREE.LoadingManager
): Promise<THREE.Texture> {
  const blob = new Blob([data], { type: mimeType });
  // An image element uploads through the browser's colour conversion, which Godot's importer has none of.
  if (mimeType !== SVG_MIME_TYPE || !globalThis.HTMLImageElement) return decodeBitmap(blob);
  const blobUrl = URL.createObjectURL(blob);
  try {
    const loader = new THREE.TextureLoader(manager);
    return await new Promise<THREE.Texture>((resolve, reject) => {
      loader.load(blobUrl, resolve, undefined, () => {
        reject(new Error('Failed to decode texture'));
      });
    });
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

/** Unpremultiplied, unconverted texels: WebGL flips no bitmap, and the basic material reads `flipY`. */
async function decodeBitmap(blob: Blob): Promise<THREE.Texture> {
  const bitmap = await decodedBitmap(blob);
  const texels = readImagePixels(bitmap) ?? (await readFittedToReadback(blob, imageSize(bitmap)));
  if (isBitmap(bitmap)) bitmap.close();
  // A bitmap of its own would upload upside down, as WebGL flips no bitmap.
  if (!texels)
    throw new Error(`Failed to decode texture: the readback of a ${blob.type} image gave no texels`);
  return decodedTexelsTexture(texels);
}

async function decodedBitmap(blob: Blob, resize: ImageBitmapOptions = {}): Promise<ImageBitmap> {
  try {
    // eslint-disable-next-line no-restricted-globals -- the one decode, which reads the bitmap's texels
    return await createImageBitmap(blob, {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
      ...resize,
    });
  } catch (error) {
    throw new Error(`Failed to decode texture: ${String(error)}`, { cause: error });
  }
}

/** An image over the texture limit, at the size THREE fits it to (`WebGLTextures.js` resizeImage). */
async function readFittedToReadback(
  blob: Blob,
  size: ImageSize | undefined
): Promise<ImagePixels | undefined> {
  const limit = readbackSizeLimit();
  if (!size || limit === undefined) return undefined;
  const scale = limit / Math.max(size.width, size.height);
  if (scale >= 1) return undefined;
  const fitted = await decodedBitmap(blob, {
    resizeWidth: Math.floor(scale * size.width),
    resizeHeight: Math.floor(scale * size.height),
    resizeQuality: 'high',
  });
  try {
    return readImagePixels(fitted);
  } finally {
    if (isBitmap(fitted)) fitted.close();
  }
}

/** The texels `decodeBitmap` read back, held by nothing else yet. */
function decodedTexelsOf(texture: THREE.Texture): MipLevel | undefined {
  if (!(texture as THREE.DataTexture).isDataTexture) return undefined;
  const { data, width, height } = texture.image as { data: unknown; width: number; height: number };
  return data instanceof Uint8Array ? { data, width, height } : undefined;
}

function isBitmap(image: unknown): image is ImageBitmap {
  return typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap;
}

/**
 * Bytes of `pixels` a pass may rewrite. A `DataTexture`'s own buffer is a cached resource that
 * other consumers share, so it is copied. A readback is already a fresh buffer.
 */
function writableTexels(pixels: ImagePixels, texture: THREE.Texture): Uint8Array {
  const isOwnBuffer = pixels.data === (texture.image as { data?: unknown }).data;
  return isOwnBuffer || !(pixels.data instanceof Uint8Array) ? new Uint8Array(pixels.data) : pixels.data;
}

/** `texelTexture` of `levels`, which replaces `texture` and disposes it. */
function replacedByTexels(texture: THREE.Texture, levels: MipLevel[]): THREE.DataTexture {
  const replaced = texelTexture(texture, levels);
  texture.dispose();
  return replaced;
}
