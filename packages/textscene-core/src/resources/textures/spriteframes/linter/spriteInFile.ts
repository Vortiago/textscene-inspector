import { perObject } from '@textscene/utils/perObject';
import type { TscnInternalResource } from '../../../../parser/types.js';
import { resolveSubResourceRef } from '../../../SubResourceResolver.js';
import { loadedSprite, type LoadingSprite } from '../loadingSprite.js';
import { storedAnimations, type StoredAnimation } from '../storedAnimations.js';

// Many sprites of a scene share one SpriteFrames, and each read parses its whole list.
const animationsOf = perObject(({ data }: TscnInternalResource) => storedAnimations(data.animations));

/**
 * Null where a line names a SpriteFrames that the file does not hold or Godot cannot read.
 * @canonical The sprite that the lines of a node load on the SpriteFrames of its own file, for a linter rule
 */
export function spriteInFile(
  lines: Iterable<readonly [property: string, text: string]>,
  resources: readonly TscnInternalResource[]
): LoadingSprite<StoredAnimation> | null {
  let isKnown = true;
  const sprite = loadedSprite(lines, (ref) => {
    const resource = resolveSubResourceRef(ref, resources);
    const animations = resource?.type === 'SpriteFrames' ? animationsOf(resource) : null;
    isKnown &&= animations !== null;
    return animations;
  });
  return isKnown ? sprite : null;
}
