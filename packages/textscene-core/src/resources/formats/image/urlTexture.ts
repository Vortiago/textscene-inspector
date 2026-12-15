import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { asDecodedImage, workerPageImageDecoder, type PageImageDecoder } from './pageImageDecoder';

/**
 * The texture of the image at `url`, empty until it decodes, as `TextureLoader.load` gives it. A
 * render worker's holds the texels its page decoded.
 */
export function urlTexture(url: string): THREE.Texture {
  const onPage = workerPageImageDecoder();
  return onPage ? textureFromPage(onPage, url) : new THREE.TextureLoader().load(url);
}

/** Empty until the page answers, as an image texture is until it loads. */
function textureFromPage(onPage: PageImageDecoder, url: string): THREE.Texture {
  const texture = asDecodedImage(new THREE.DataTexture());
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
