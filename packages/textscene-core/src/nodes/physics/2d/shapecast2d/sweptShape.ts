import type { Rect2 } from '../../../../godot/math/rect2';
import type { ResourceKind } from '../../../../resources/reading';
import { SHAPE_2D } from '../../../../resources/shapes/shape2d';
import type { ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';
import { SHAPE_2D_RECT } from '../../../../resources/shapes/shape2d/rects';

export interface SweptShape {
  drawing: ShapeDrawing;
  /** Its `get_rect`, whose diagonal spaces the steps. */
  rect: Rect2;
}

export const SWEPT_SHAPE_2D: ResourceKind<SweptShape> = {
  ...SHAPE_2D,
  decode: (...resource) => {
    const drawing = SHAPE_2D.decode(...resource);
    const rect = SHAPE_2D_RECT.decode(...resource);
    return drawing && rect && { drawing, rect };
  },
};
