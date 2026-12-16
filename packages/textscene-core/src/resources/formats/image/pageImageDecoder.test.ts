import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  asDecodedImage,
  decodedTexelsTexture,
  decodeImagesOnPage,
  decodeOnPage,
  workerPageImageDecoder,
  type PageImageDecoder,
} from './pageImageDecoder';

const texels = { data: new Uint8Array([1, 2, 3, 4]), width: 1, height: 1 };

/** Makes `ImageLoader` decode every url to `image`. */
function decodeTo(image: unknown) {
  return vi.spyOn(THREE.ImageLoader.prototype, 'loadAsync').mockResolvedValue(image as HTMLImageElement);
}

afterEach(() => {
  decodeImagesOnPage(null);
  vi.restoreAllMocks();
});

describe('decodeImagesOnPage', () => {
  it('sets the decoder the worker reads, and null clears it', () => {
    const decoder: PageImageDecoder = async () => texels;
    expect(workerPageImageDecoder()).toBeNull();

    decodeImagesOnPage(decoder);
    expect(workerPageImageDecoder()).toBe(decoder);

    decodeImagesOnPage(null);
    expect(workerPageImageDecoder()).toBeNull();
  });
});

describe('decodeOnPage', () => {
  it('reads the texels of the decoded image at scale one', async () => {
    const loadAsync = decodeTo({ ...texels });
    expect(await decodeOnPage('a.png', 1)).toMatchObject(texels);
    expect(loadAsync).toHaveBeenCalledWith('a.png');
  });

  it('reads the texels of a canvas the image is drawn on at another scale', async () => {
    const scaledTexels = { data: new Uint8Array(16), width: 2, height: 2 };
    const canvas = { ...scaledTexels, getContext: () => ({ drawImage: vi.fn() }) };
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement);
    decodeTo({ width: 1, height: 1 });

    expect(await decodeOnPage('a.svg', 2)).toMatchObject(scaledTexels);
  });

  it('names the url when the readback gives no texels', async () => {
    decodeTo({ width: 0, height: 0 });
    await expect(decodeOnPage('empty.png', 1)).rejects.toThrow(/expected the texels of empty\.png, got none/);
  });

  it('cuts a long url in the error to 64 characters', async () => {
    decodeTo({ width: 0, height: 0 });
    const url = `data:image/png;base64,${'A'.repeat(100)}`;
    await expect(decodeOnPage(url, 1)).rejects.toThrow(`expected the texels of ${url.slice(0, 64)}, got`);
  });
});

describe('asDecodedImage', () => {
  it('samples and flips as a loaded texture does, and returns the texture', () => {
    const texture = new THREE.Texture();
    expect(asDecodedImage(texture)).toBe(texture);
    expect(texture).toMatchObject({
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearMipmapLinearFilter,
      generateMipmaps: true,
      flipY: true,
    });
  });
});

describe('decodedTexelsTexture', () => {
  it('holds the texels as RGBA data, flagged for upload', () => {
    const texture = decodedTexelsTexture(texels);
    expect(texture.image).toMatchObject(texels);
    expect(texture.format).toBe(THREE.RGBAFormat);
    expect(texture.flipY).toBe(true);
    expect(texture.version).toBeGreaterThan(0);
  });
});
