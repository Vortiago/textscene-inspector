import type { LoadingSprite } from '../../../resources/textures/spriteframes/loadingSprite';
import type { SpriteFramesAnimation } from '../../../resources/textures/spriteframes/types';

/** Null clears the geometry base. Undefined means the animation is absent, sprite_3d.cpp:1036-1043. */
export function selectedFrameTexture<Frame>(
  sprite: LoadingSprite<SpriteFramesAnimation<Frame>> | null
): Frame | null | undefined {
  const clip = sprite?.clip();
  return sprite && clip ? (clip.frames[sprite.frame] ?? null) : undefined;
}
