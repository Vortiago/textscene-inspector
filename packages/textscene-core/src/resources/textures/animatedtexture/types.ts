import type { AnimatedTexturePlayback } from '../../../godot/scene/animatedTexture.js';

export const ANIMATED_TEXTURE_TYPE = 'AnimatedTexture';
export interface AnimatedTextureData extends AnimatedTexturePlayback {
  readonly textures: readonly (string | undefined)[];
}
