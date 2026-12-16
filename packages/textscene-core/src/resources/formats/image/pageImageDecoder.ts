import * as THREE from 'three';
import { drawnAtScale } from './scaledRaster';
import { readImagePixels, type ImagePixels } from './imagePixels';

/** Texels at `scale` times the image's size, top row first, as WebGL uploads the page's own image. */
export type PageImageDecoder = (url: string, scale: number) => Promise<ImagePixels>;

/** Written by the render worker as it starts, and cleared as it stops: a worker serves one page. */
let pageImageDecoder: PageImageDecoder | null = null;

export function decodeImagesOnPage(decoder: PageImageDecoder | null): void {
  pageImageDecoder = decoder;
}

/**
 * Null on the page's own thread, which decodes for itself.
 *
 * @canonical The page decoder a render worker's images go through
 */
export function workerPageImageDecoder(): PageImageDecoder | null {
  return pageImageDecoder;
}

/** The page's half: decodes in an image element, and draws a scaled SVG through a canvas. */
export async function decodeOnPage(url: string, scale: number): Promise<ImagePixels> {
  const image = await new THREE.ImageLoader().loadAsync(url);
  const source = (scale === 1 ? null : drawnAtScale(image, scale)) ?? image;
  const pixels = readImagePixels(source);
  if (!pixels) throw new Error(`expected the texels of ${url.slice(0, 64)}, got none from the readback`);
  return pixels;
}

/**
 * A texture of decoded texels, top row first, which samples and flips as a decoded image's does.
 *
 * @canonical A texture of decoded texels
 */
export function decodedTexelsTexture({ data, width, height }: ImagePixels): THREE.DataTexture {
  const texture = asDecodedImage(new THREE.DataTexture(data, width, height, THREE.RGBAFormat));
  texture.needsUpdate = true;
  return texture;
}

/** The sampling of a texture `TextureLoader` makes, and its flip: the bytes are top row first. */
export function asDecodedImage<T extends THREE.Texture>(texture: T): T {
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.flipY = true;
  return texture;
}
