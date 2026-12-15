/**
 * Image decodes a render worker hands to its page. A worker decodes no SVG, and the VS Code webview
 * lets it fetch no `data:` or `blob:` URL, so the page's image element decodes these.
 */

import * as THREE from 'three';
import { drawnAtScale } from './scaledRaster';
import { readImagePixels, type ImagePixels } from './imagePixels';

/**
 * The texels of the image at `url` drawn at `scale` times its own size, top row first: the bytes
 * WebGL uploads from the page's own image, so the worker's texture holds what the page's would.
 */
export type PageImageDecoder = (url: string, scale: number) => Promise<ImagePixels>;

/** Written by the render worker as it starts, and cleared as it stops: a worker serves one page. */
let pageImageDecoder: PageImageDecoder | null = null;

export function decodeImagesOnPage(decoder: PageImageDecoder | null): void {
  pageImageDecoder = decoder;
}

/** Null on the page's own thread, which decodes for itself. */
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

/** A texture of the page's texels, which samples and flips as a decoded image's does. */
export function pageDecodedTexture({ data, width, height }: ImagePixels): THREE.DataTexture {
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
