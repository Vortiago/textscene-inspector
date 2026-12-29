import { lineCommand, type ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';

const LENGTH = 20;
const HEAD_SIZE = 8;
const HEAD_HALF_WIDTH = Math.SQRT1_2 * HEAD_SIZE;

// collision_shape_2d.cpp:117, collision_polygon_2d.cpp:153
/** @canonical The one-way arrow of a collision shape or polygon */
export function oneWayArrow(lineWidth: number): ShapeDrawing {
  return [
    lineCommand({ x: 0, y: 0 }, { x: 0, y: LENGTH }, lineWidth),
    {
      kind: 'fill',
      points: [
        { x: 0, y: LENGTH + HEAD_SIZE },
        { x: HEAD_HALF_WIDTH, y: LENGTH },
        { x: -HEAD_HALF_WIDTH, y: LENGTH },
      ],
      role: 'shape',
    },
  ];
}
