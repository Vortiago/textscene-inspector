import type { FakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { seedImportedTexture } from '../../resources/testing/seedImportedTexture';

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
  seedImportedTexture(fake, path, { width: side, height: side });
}
