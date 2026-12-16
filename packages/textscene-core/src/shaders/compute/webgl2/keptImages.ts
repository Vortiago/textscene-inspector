import type * as THREE from 'three';
import type { ComputeImage } from '../dispatchTypes.js';

/** An image's texture, and the target a stored image draws into. */
export interface ImageResources {
  readonly texture: THREE.DataTexture;
  readonly target: THREE.WebGLRenderTarget | undefined;
}

/** An image a dispatch gives, by its resource name, and whether the program stores into it. */
export interface GivenImage {
  readonly name: string;
  readonly image: ComputeImage;
  readonly isStored: boolean;
}

/** Whether `kept` holds `given` as it is: the same size, and a target only where the program stores. */
export function fitsKept(kept: ImageResources, { image, isStored }: GivenImage): boolean {
  const { width, height } = kept.texture.image;
  return width === image.width && height === image.height && !!kept.target === isStored;
}

/** Disposes each kept image the dispatch resizes, so no old image is held while its replacement is made. */
export function disposeResized(kept: Map<string, ImageResources>, given: readonly GivenImage[]): void {
  for (const each of given) {
    const found = kept.get(each.name);
    if (!found || fitsKept(found, each)) continue;
    found.texture.dispose();
    found.target?.dispose();
    kept.delete(each.name);
  }
}
