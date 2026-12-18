import type { LoadingSprite } from '../../../resources/textures/spriteframes/loadingSprite';

/** Null clears the geometry base. Undefined means the animation is absent, sprite_3d.cpp:1036-1043. */
export function selectedFrameTexture<Frame>(sprite: LoadingSprite<Frame> | null): Frame | null | undefined {
  const clip = sprite?.clip();
  return sprite && clip ? (clip.frames[sprite.frame] ?? null) : undefined;
}
