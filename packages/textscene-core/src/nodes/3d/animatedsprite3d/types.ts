import type { GeometryInstance3DProperties } from '../geometryinstance3d/types';
import type { SpriteBase3DProperties } from '../sprites/shared/types';

/**
 * `sprite_frames`, `animation` and `frame` stay raw, since their order decides the frame.
 */
export type AnimatedSprite3DProperties = GeometryInstance3DProperties & SpriteBase3DProperties;
