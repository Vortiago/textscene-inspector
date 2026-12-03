import { slotInt } from '../../../godot/variant/intSlots.js';
import type { ResourceKind } from '../../reading';
import { readBezierData, type BezierDataFormat } from './bezierData';
import { resizeBezierPoints } from './pointCount';

/** How one Bézier curve class reads its control points. */
export interface BezierCurveReader<P> {
  readonly format: BezierDataFormat;
  /** The `"points"` value text as flat floats. Throws on a value it cannot read. */
  readonly parse: (points: string) => Float32Array;
  /** The control point whose floats start at `base`. */
  readonly pointAt: (flat: Float32Array, base: number) => P;
  /** The point `_add_point` appends: every handle and the position at zero. */
  readonly origin: () => P;
}

/**
 * The control points of the reader's class, from any origin. `set_curve` takes a `Ref` of that
 * class, so a resource of another class draws nothing.
 */
export function bezierCurveKind<P>(reader: BezierCurveReader<P>): ResourceKind<P[]> {
  const { className } = reader.format;
  return {
    name: className,
    accepts: (type) => type === className,
    decode: (held) => decodeBezierCurve(held.properties, reader),
  };
}

/** A Curve2D body loads no control points if its `_data` fails to parse or `_set_data` refuses it. */
function decodeBezierCurve<P>(data: Readonly<Record<string, string>>, reader: BezierCurveReader<P>): P[] {
  return resizeLoadedBezierPoints(readControlPoints(data._data, reader), data.point_count, reader.origin);
}

/** Both curve decoders apply `point_count` after `_data`, in the order Godot writes them. */
export function resizeLoadedBezierPoints<P>(
  points: P[],
  countText: string | undefined,
  origin: () => P
): P[] {
  const count = countText === undefined ? null : slotInt(countText);
  return count === null ? points : resizeBezierPoints(points, count, origin);
}

export function readControlPoints<P>(value: string | undefined, reader: BezierCurveReader<P>): P[] {
  if (value === undefined) return [];
  const read = readBezierData(value, reader.format);
  if (read.refusal !== null) return [];

  let flat: Float32Array;
  try {
    flat = reader.parse(read.loaded.points);
  } catch {
    return [];
  }

  const points: P[] = [];
  for (let i = 0; i < read.loaded.controlPoints; i++) {
    points.push(reader.pointAt(flat, i * reader.format.floatsPerPoint));
  }
  return points;
}
