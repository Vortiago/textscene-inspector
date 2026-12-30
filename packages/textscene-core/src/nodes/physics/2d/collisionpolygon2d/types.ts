import type { EnumValue } from '../../../../godot/classdb/enumNames';
import type { CollisionPolygon2DBuildMode } from '../../../../godot/scene/collisionPolygon2d';
import type { Node2DProperties } from '../../../base/node2d/types';

export interface CollisionPolygon2DProperties extends Node2DProperties {
  /** x, y for each point. */
  polygon: Float32Array;
  build_mode: EnumValue<typeof CollisionPolygon2DBuildMode>;
  one_way_collision: boolean;
}
