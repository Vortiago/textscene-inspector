import { boolOr, enumOr, floatOr, intOr, vec2Or } from '../../../../parser/valueParsers';
import { parseMaterialFor2dFields } from '../../../../parser/materialFor2dParser';
import { parseColor } from '../../../../utils/colorParser';
import { Vector3Axis } from '../../../../godot/math/vector3Axis';
import { type SpriteBase3DProperties } from './types';
import { BillboardMode } from '../../../../godot/rendering/materials/billboardMode';

/** @canonical Parse the properties SpriteBase3D gives its quad and material */
export function parseSpriteBase3D(
  properties: Record<string, string>,
  nodeType: string
): SpriteBase3DProperties {
  return {
    // PARTICLES exceeds the SpriteBase3D range, sprite_3d.cpp:598.
    billboard: enumOr(properties.billboard, BillboardMode.BILLBOARD_DISABLED, [
      BillboardMode.BILLBOARD_DISABLED,
      BillboardMode.BILLBOARD_ENABLED,
      BillboardMode.BILLBOARD_FIXED_Y,
    ]),
    axis: enumOr(properties.axis, Vector3Axis.Z, [Vector3Axis.X, Vector3Axis.Y, Vector3Axis.Z]),
    pixel_size: floatOr(properties.pixel_size, 0.01),
    offset: vec2Or(properties.offset, { x: 0, y: 0 }, nodeType),
    centered: boolOr(properties.centered, true),
    flip_h: boolOr(properties.flip_h, false),
    flip_v: boolOr(properties.flip_v, false),
    transparent: boolOr(properties.transparent, true),
    modulate: parseColor(properties.modulate),
    ...parseMaterialFor2dFields(properties, nodeType),
    render_priority: intOr(properties.render_priority, 0),
  };
}
