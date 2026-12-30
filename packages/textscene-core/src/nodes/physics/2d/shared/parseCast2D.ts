import { CAST_2D_DEFAULT_ENABLED, CAST_2D_DEFAULT_TARGET_POSITION } from '../../../../godot/scene/cast2d';
import type { Vector2 } from '../../../../godot/math/vector';
import type { ParsedHeading } from '../../../../parser/utils';
import { boolOr, realVec2Or } from '../../../../parser/valueParsers';
import { parseNode2D } from '../../../base/node2d/parser';
import type { Node2DProperties } from '../../../base/node2d/types';

export interface Cast2DProperties extends Node2DProperties {
  enabled: boolean;
  target_position: Vector2;
}

/** @canonical What RayCast2D and ShapeCast2D both parse */
export function parseCast2D(heading: ParsedHeading, properties: Record<string, string>): Cast2DProperties {
  const label = heading.attributes.type;
  return {
    ...parseNode2D(heading, properties),
    enabled: boolOr(properties.enabled, CAST_2D_DEFAULT_ENABLED, `${label} enabled`),
    target_position: realVec2Or(
      properties.target_position,
      CAST_2D_DEFAULT_TARGET_POSITION,
      `${label} target_position`
    ),
  };
}
