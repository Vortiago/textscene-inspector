import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { decodeImagesOnPage, type PageImageDecoder } from './pageImageDecoder';
import { urlTexture } from './urlTexture';

afterEach(() => decodeImagesOnPage(null));

describe('urlTexture', () => {
  it('loads through the page’s image element on the page', () => {
    const load = vi.spyOn(THREE.TextureLoader.prototype, 'load');

    urlTexture('data:image/svg+xml,<svg/>');

    expect(load).toHaveBeenCalledWith('data:image/svg+xml,<svg/>');
    load.mockRestore();
  });

  it('fills a render worker’s texture with the texels the page decoded, flipped on upload as an image is', async () => {
    const pixels = { data: new Uint8Array([1, 2, 3, 255]), width: 1, height: 1 };
    decodeImagesOnPage((async () => pixels) as PageImageDecoder);

    const texture = urlTexture('data:image/svg+xml,<svg/>');

    await vi.waitFor(() => expect(texture.image).toMatchObject({ width: 1, height: 1 }));
    expect([...(texture.image as { data: Uint8Array }).data]).toEqual([1, 2, 3, 255]);
    expect(texture).toMatchObject({
      flipY: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
  });
});
