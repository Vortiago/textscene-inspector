import { storedReal } from '../../../../godot/math/real';
import type { Rgba } from '../../../../godot/math/math';
import type { Rect2 } from '../../../../godot/math/rect2';
import { vector2Add, vector2Length, vector2Scaled, type Vector2 } from '../../../../godot/math/vector';
import type { ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';
import { arrowDrawing } from '../../../../resources/shapes/shape2d/drawings';
import { warnOnce } from '../../../../utils/warnOnce';
import type { ShapePart } from '../shared/shapeLayers';

export interface SweptShape {
  drawing: ShapeDrawing;
  /** Its `get_rect`, whose diagonal spaces the steps. */
  rect: Rect2;
}

const LEAST_STEPS = 2;
/** The steps in one diagonal of the shape. */
const STEPS_PER_DIAGONAL = 4;
/** About a second of circles. A cast of more steps draws its arrow alone. */
const MOST_STEPS = 2 ** 14;

/** The shape at each step of the cast, then the arrow to the target. */
// shape_cast_2d.cpp:237
export function sweptParts(shape: SweptShape, target: Vector2, colour: Rgba): ShapePart[] {
  const drawings = sweptDrawings(shape, target);
  if (target.x !== 0 || target.y !== 0) drawings.push(arrowDrawing(target));
  return drawings.map((drawing) => ({ drawing, colour }));
}

function sweptDrawings({ drawing, rect }: SweptShape, target: Vector2): ShapeDrawing[] {
  const steps = stepsAlong(target, rect);
  // The cast of infinity to `int` is negative on x86, so Godot draws no shape of a zero diagonal.
  if (steps === Infinity) return [];
  if (steps > MOST_STEPS) {
    warnOnce(drawing, 'refused steps', `[ShapeCast2D] Drawing the arrow alone: ${steps} steps are too many`);
    return [];
  }
  return Array.from({ length: steps + 1 }, (_, i) =>
    movedDrawing(drawing, vector2Scaled(target, storedReal(i / steps)))
  );
}

function stepsAlong(target: Vector2, { w, h }: Rect2): number {
  const diagonals = storedReal(vector2Length(target) / vector2Length({ x: w, y: h }));
  return Math.trunc(Math.max(LEAST_STEPS, storedReal(diagonals * STEPS_PER_DIAGONAL)));
}

function movedDrawing(drawing: ShapeDrawing, offset: Vector2): ShapeDrawing {
  return drawing.map((command) => ({
    ...command,
    points: command.points.map((point) => vector2Add(point, offset)),
  }));
}
