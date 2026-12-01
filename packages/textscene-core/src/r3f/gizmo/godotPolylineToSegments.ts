import { writeGodotPointAsThree } from '../node2dTransform';
import { FLOATS_PER_VERTEX } from '../../godot/math/vector';

type WritePoint = (out: Float32Array, offset: number, x: number, y: number) => void;

/** Each segment's two points, `floats` a point, or null for fewer than 2 whole points. */
function polylineSegments(
  points: ArrayLike<number>,
  closed: boolean,
  floats: number,
  writePoint: WritePoint
): Float32Array | null {
  const n = Math.floor(points.length / 2);
  if (n < 2) return null;
  const segCount = closed ? n : n - 1;
  const out = new Float32Array(segCount * 2 * floats);
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const o = i * 2 * floats;
    writePoint(out, o, points[i * 2]!, points[i * 2 + 1]!);
    writePoint(out, o + floats, points[j * 2]!, points[j * 2 + 1]!);
  }
  return out;
}

/** A Godot polyline as three.js segment positions `[ax,ay,0, bx,by,0, …]`, ready for `<GizmoLine>`. */
export function godotPolylineToSegments(points: ArrayLike<number>, closed: boolean): Float32Array | null {
  return polylineSegments(points, closed, FLOATS_PER_VERTEX, writeGodotPointAsThree);
}

/** A Godot polyline as edges `[ax,ay, bx,by, …]` in Godot's own frame, as an occluder holds them. */
export function godotPolylineEdges(points: ArrayLike<number>, closed: boolean): Float32Array | null {
  return polylineSegments(points, closed, 2, writeGodotPoint);
}

function writeGodotPoint(out: Float32Array, offset: number, x: number, y: number): void {
  out[offset] = x;
  out[offset + 1] = y;
}
