import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { asDecodedImage, workerPageImageDecoder, type PageImageDecoder } from './pageImageDecoder';

/**
 * Empty until it decodes, as `TextureLoader.load` gives it. A render worker's holds its page's texels.
 *
 * @canonical A texture of an image URL, on the page or in a render worker
 */
export function urlTexture(url: string): THREE.Texture {
  const onPage = workerPageImageDecoder();
  return onPage ? textureFromPage(onPage, url) : new THREE.TextureLoader().load(url);
}

/** Empty until the page answers, as an image texture is until it loads. */
function textureFromPage(onPage: PageImageDecoder, url: string): THREE.Texture {
  // Sized 0, not three's 1x1: a caller that tiles by the image's size reads 1x1 as a loaded icon.
  const texture = asDecodedImage(new THREE.DataTexture(null, 0, 0));
  onPage(url, 1).then(
    ({ data, width, height }) => {
      texture.image = { data, width, height };
      texture.needsUpdate = true;
    },
    // As `TextureLoader.load`, which leaves the texture empty and the caller drawing.
    (error: unknown) => logger.warn(`[urlTexture] the page decoded no image at ${url.slice(0, 64)}`, error)
  );
  return texture;
}
