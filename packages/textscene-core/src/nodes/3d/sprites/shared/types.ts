import type { MaterialFor2dFields } from '../../../../parser/materialFor2dParser';
import type { BillboardMode } from '../../../../godot/rendering/materials/billboardMode';
import type { Vector3Axis } from '../../../../godot/math/vector3Axis';
import type { Rgba } from '../../../../godot/math/math';
import type { Vector2 } from '../../../../godot/math/vector';
import type { EnumValue } from '../../../../godot/classdb/enumNames.js';

export interface SpriteBase3DProperties extends MaterialFor2dFields {
  /** Billboard mode (default: DISABLED, as for Label3D). */
  billboard: EnumValue<typeof BillboardMode>;

  /** The axis the sprite faces (default: Z, `sprite_3d.h:77`). */
  axis: EnumValue<typeof Vector3Axis>;

  /** Size of one texture pixel in 3D world units (default: 0.01). */
  pixel_size: number;

  /** Displacement in pixels from the node origin (default: 0, 0). */
  offset: Vector2;

  /** Centre the quad on the offset by default. When false, put its lower-left corner at the offset. */
  centered: boolean;

  /** Mirror the texture horizontally or vertically (default false). */
  flip_h: boolean;
  flip_v: boolean;

  /** Use the texture's alpha for transparency (Godot default true). */
  transparent: boolean;

  /** Colour tint (default: white). */
  modulate: Rgba;

  /** Render priority within the alpha-blended bucket (default: 0). */
  render_priority: number;
}
