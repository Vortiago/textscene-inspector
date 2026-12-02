import type { GeometryInstance3DProperties } from '../geometryinstance3d/types';
import type { SpriteFrameProps } from '../../../r3f/spriteFrame';
import type { SpriteBase3DProperties } from '../sprites/shared/types';

export interface Sprite3DProperties
  extends GeometryInstance3DProperties, SpriteBase3DProperties, SpriteFrameProps {
  texture?: string;
}
