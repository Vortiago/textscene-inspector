import type { ClickedItem } from '../../../r3f/editRect/selectsOnClick';
import { isNearSegment } from '../../../godot/math/geometry2d';
import { bezierInterpolatef } from '../../../godot/math/math';
import { storedReal } from '../../../godot/math/real';
import { PATH_2D_PICK_SAMPLES_PER_SPAN } from '../../../godot/scene/path2d';
import type { Vector2 } from '../../../godot/math/vector';
import { CURVE_2D } from '../../../resources/curves/curve2d/decode';
import type { Curve2DControlPoint } from '../../../resources/curves/curve2d/types';
import type { Path2DProperties } from './types';

/** path_2d.cpp:64-88: within the tolerance of a span's eight-sample polyline. */
export function path2DSelectsOnClick(
  { node, resourceOf }: ClickedItem,
  local: Vector2,
  tolerance: number
): boolean {
  const points = resourceOf((node.properties as Path2DProperties).curve, CURVE_2D);
  if (!points) return false;
  for (let i = 0; i < points.length; i++) {
    let from = points[i]!.position;
    for (let j = 1; j <= PATH_2D_PICK_SAMPLES_PER_SPAN; j++) {
      const to = curve2DSample(points, i, storedReal(j / PATH_2D_PICK_SAMPLES_PER_SPAN));
      if (isNearSegment(local, from, to, tolerance)) return true;
      from = to;
    }
  }
  return false;
}

/** `Curve2D::sample` (curve.cpp:813-829). */
function curve2DSample(points: readonly Curve2DControlPoint[], index: number, offset: number): Vector2 {
  if (index >= points.length - 1) return points[points.length - 1]!.position;
  const { position: p0, out } = points[index]!;
  const { position: p3, in: inHandle } = points[index + 1]!;
  const p1 = { x: p0.x + out.x, y: p0.y + out.y };
  const p2 = { x: p3.x + inHandle.x, y: p3.y + inHandle.y };
  return {
    x: bezierInterpolatef(p0.x, p1.x, p2.x, p3.x, offset),
    y: bezierInterpolatef(p0.y, p1.y, p2.y, p3.y, offset),
  };
}
