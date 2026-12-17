import type * as THREE from 'three';
import type { FakeResourceLoader } from './createFakeResourceLoader';

export function seedImportedTexture(
  fake: FakeResourceLoader,
  path: string,
  image: { width: number; height: number }
) {
  fake.loadOutcomes.seed(path, { isFailed: false });
  fake.textures.seed(path, { image } as unknown as THREE.Texture);
}
