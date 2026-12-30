import { ONE_WAY_ARROW_HEAD_SIZE, ONE_WAY_ARROW_LENGTH } from '../../../../godot/scene/oneWayArrow';
import { lineCommand, type ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';

const HEAD_HALF_WIDTH = Math.SQRT1_2 * ONE_WAY_ARROW_HEAD_SIZE;

// collision_shape_2d.cpp:117, collision_polygon_2d.cpp:151
/** @canonical The one-way arrow of a collision shape or polygon */
export function oneWayArrow(lineWidth: number): ShapeDrawing {
  return [
    lineCommand({ x: 0, y: 0 }, { x: 0, y: ONE_WAY_ARROW_LENGTH }, lineWidth),
    {
      kind: 'fill',
      points: [
        { x: 0, y: ONE_WAY_ARROW_LENGTH + ONE_WAY_ARROW_HEAD_SIZE },
        { x: HEAD_HALF_WIDTH, y: ONE_WAY_ARROW_LENGTH },
        { x: -HEAD_HALF_WIDTH, y: ONE_WAY_ARROW_LENGTH },
      ],
      role: 'shape',
    },
  ];
}
