import * as THREE from 'three';
import type { FakeResourceLoader } from './createFakeResourceLoader';

/** An image as the loader holds it once imported: a size read waits for the load outcome too. */
export function seedImportedTexture(
  fake: FakeResourceLoader,
  path: string,
  image: { width: number; height: number }
) {
  const texture = new THREE.Texture();
  texture.image = image;
  fake.loadOutcomes.seed(path, { isFailed: false, resourceType: 'CompressedTexture2D' });
  fake.textures.seed(path, texture);
}
