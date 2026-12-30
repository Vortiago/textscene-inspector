import { storedReal } from '../../../../godot/math/real';
import type { Rgba } from '../../../../godot/math/math';
import type { Rect2 } from '../../../../godot/math/rect2';
import { vector2Add, vector2Length, vector2Scaled, type Vector2 } from '../../../../godot/math/vector';
import type { ShapeDrawing } from '../../../../resources/shapes/shape2d/drawing';
import type { MeasuredShape2D } from '../../../../resources/shapes/shape2d';
import { arrowDrawing } from '../../../../resources/shapes/shape2d/drawings';
import { SHAPE_CAST_2D_LEAST_STEPS, SHAPE_CAST_2D_STEPS_PER_DIAGONAL } from '../../../../godot/scene/cast2d';
import { warnOnce } from '../../../../utils/warnOnce';
import type { ShapePart } from '../../../../r3f/shapeDrawing/shapeLayers';

/** About 30 ms a frame in software WebGL, as each step is two draws. A longer cast draws its arrow alone. */
const MOST_STEPS = 2 ** 12;

/** About 40 MB of points. Only a polygon of over a hundred corners reaches it before the steps. */
const MOST_POINTS = 2 ** 19;

/** The shape at each step of the cast, then the arrow to the target. */
// shape_cast_2d.cpp:237
export function sweptParts(shape: MeasuredShape2D, target: Vector2, colour: Rgba): ShapePart[] {
  const drawings = sweptDrawings(shape, target);
  if (target.x !== 0 || target.y !== 0) drawings.push(arrowDrawing(target));
  return drawings.map((drawing) => ({ drawing, colour }));
}

function sweptDrawings({ drawing, rect }: MeasuredShape2D, target: Vector2): ShapeDrawing[] {
  const steps = stepsAlong(target, rect);
  // The cast of infinity to `int` is negative on x86, so Godot draws no shape of a zero diagonal.
  if (steps === Infinity) return [];
  const points = drawing.reduce((count, command) => count + command.points.length, 0);
  if (steps > MOST_STEPS || steps * points > MOST_POINTS) {
    warnOnce(
      drawing,
      'refused steps',
      `[ShapeCast2D] Drawing the arrow alone: ${steps} steps of ${points} points are too many`
    );
    return [];
  }
  return Array.from({ length: steps + 1 }, (_, i) =>
    movedDrawing(drawing, vector2Scaled(target, storedReal(i / steps)))
  );
}

function stepsAlong(target: Vector2, { w, h }: Rect2): number {
  const diagonals = storedReal(
    vector2Length({ x: storedReal(target.x), y: storedReal(target.y) }) / vector2Length({ x: w, y: h })
  );
  return Math.trunc(
    Math.max(SHAPE_CAST_2D_LEAST_STEPS, storedReal(diagonals * SHAPE_CAST_2D_STEPS_PER_DIAGONAL))
  );
}

function movedDrawing(drawing: ShapeDrawing, offset: Vector2): ShapeDrawing {
  return drawing.map((command) => ({
    ...command,
    points: command.points.map((point) => vector2Add(point, offset)),
  }));
}
