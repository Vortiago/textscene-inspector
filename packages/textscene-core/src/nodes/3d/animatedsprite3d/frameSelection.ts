import { loadedSprite } from '../../../resources/textures/spriteframes/loadingSprite';
import { propertyWrites } from '../../../parser/overridePropertyWrites';
import type { SpriteFramesAnimation } from '../../../resources/textures/spriteframes/types';

/** Null clears the geometry base. Undefined means the animation is absent, sprite_3d.cpp:1036-1043. */
export function selectedFrameTexture(
  raw: Readonly<Record<string, string>>,
  animations: ReadonlyMap<string, SpriteFramesAnimation> | null
): string | null | undefined {
  const sprite = loadedSprite(propertyWrites(raw), animations);
  const clip = sprite.clip();
  return clip ? (clip.frames[sprite.frame] ?? null) : undefined;
}
