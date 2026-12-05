import * as THREE from 'three';
import type { FakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';

export function seedAtlasTexture(
  fake: FakeResourceLoader,
  path = 'res://tiles.png',
  side: number | null = 64
): void {
  if (side === null) {
    fake.loadOutcomes.seed(path, { isFailed: true, chain: [path], cause: 'missing' });
    fake.textures.seed(path, null);
    return;
  }

  const atlas = new THREE.Texture();
  atlas.image = { width: side, height: side };
  fake.loadOutcomes.seed(path, { isFailed: false, resourceType: 'CompressedTexture2D' });
  fake.textures.seed(path, atlas);
}
