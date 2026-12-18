import type { ResourceKind, ScopedReference } from '../../reading';
import { decodeSpriteFrames } from './decode';
import type { SpriteFramesData } from './types';

/** A SpriteFrames whose frame textures resolve in the tables of the file that holds it. */
export type SpriteFrames = SpriteFramesData<ScopedReference>;

export const SPRITE_FRAMES: ResourceKind<SpriteFrames> = {
  name: 'SpriteFrames',
  accepts: (type) => type === 'SpriteFrames',
  decode: ({ properties }, follow) => decodeSpriteFrames(properties, (ref) => follow.reference(ref)),
};
