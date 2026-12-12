import { IDENTITY_BASIS, type BasisComponents } from '../../../godot/math/basis.js';
import { bezierInterpolatef, clamp, cubicInterpolatef, lerpf } from '../../../godot/math/math.js';
import { storedReal as f } from '../../../godot/math/real.js';
import {
  FLOATS_PER_VERTEX,
  vector3Add,
  vector3IsEqualApprox,
  vector3Length,
  vector3Lerp,
  vector3Sub,
  vector3Unit as unit,
  type Vector3,
} from '../../../godot/math/vector.js';
import { CURVE_3D_MAX_BAKE_DEPTH } from '../../../godot/scene/curve.js';
import { setVector3At, vector3At } from '../../shapes/packedElements';
import { lookingAt, samplePosture, transportUp, UP, ZERO } from './posture';
import type { Curve3DData } from './types';

interface Span {
  start: Vector3;
  out: Vector3;
  into: Vector3;
  end: Vector3;
}

function distance(a: Vector3, b: Vector3): number {
  const { x, y, z } = vector3Sub(a, b);
  return vector3Length(x, y, z);
}

function evaluate(span: Span, t: number, scalar: typeof bezierInterpolatef): Vector3 {
  const { start, out, into, end } = span;
  return {
    x: scalar(start.x, out.x, into.x, end.x, t),
    y: scalar(start.y, out.y, into.y, end.y, t),
    z: scalar(start.z, out.z, into.z, end.z, t),
  };
}

// math_funcs.h:472-480
function derivative(a: number, b: number, c: number, d: number, t: number): number {
  const rest = f(1 - t);
  const first = f(f(f(b - a) * 3) * f(rest * rest));
  const middle = f(f(f(f(c - b) * 6) * rest) * t);
  const last = f(f(f(d - c) * 3) * f(t * t));
  return f(f(first + middle) + last);
}

// curve.cpp:1633-1658
function tangent(span: Span, t: number): Vector3 {
  const { start, out, into, end } = span;
  if (t === 0 && vector3IsEqualApprox(out, start))
    return unit(vector3Sub(vector3IsEqualApprox(out, into) ? end : into, start));
  if (t === 1 && vector3IsEqualApprox(into, end))
    return unit(vector3Sub(end, vector3IsEqualApprox(into, out) ? start : out));
  if (vector3IsEqualApprox(out, end) && vector3IsEqualApprox(into, start))
    return unit(vector3Sub(end, start));
  return unit(evaluate(span, t, derivative));
}

const STEPS = 2 ** CURVE_3D_MAX_BAKE_DEPTH;

// Depth-ten times are multiples of 1/1024 in Godot's ordered divisions (curve.cpp:1617-1631).
function spanDivisions(span: Span, interval: number, steps: number[]): Uint16Array {
  steps.length = 0;
  function subdivide(t0: number, p0: Vector3, t1: number, p1: Vector3) {
    if (t1 - t0 > 1 && distance(p0, p1) > interval) {
      const mid = (t0 + t1) / 2;
      const pos = evaluate(span, mid / STEPS, bezierInterpolatef);
      subdivide(t0, p0, mid, pos);
      subdivide(mid, pos, t1, p1);
    } else {
      steps.push(t1);
    }
  }
  subdivide(0, span.start, STEPS, span.end);
  return Uint16Array.from(steps);
}

function intervalAt(distances: Float32Array, offset: number): { index: number; fraction: number } {
  let start = 0;
  let end = distances.length;
  while (end - start > 1) {
    const middle = Math.floor((start + end) / 2);
    if (offset <= distances[middle]!) end = middle;
    else start = middle;
  }
  const a = distances[start]!;
  const length = f(distances[start + 1]! - a);
  // curve.cpp:1899-1904
  return { index: start, fraction: length < 2 ** -23 ? 0.5 : f(f(offset - a) / length) };
}

export interface Curve3DPose {
  position: Vector3;
  basis: BasisComponents;
  tilt: number;
}

export interface BakedCurve3D {
  length: number;
  /** The length of Godot's baked point array, checked against the native bake. */
  pointCount: number;
  samplePosition(offset: number, cubic: boolean): Vector3;
  sampleWithRotation(offset: number, cubic: boolean): Curve3DPose;
}

function positionAt(positions: Float32Array, index: number, fraction: number, cubic: boolean): Vector3 {
  const from = vector3At(positions, index);
  const to = vector3At(positions, index + 1);
  if (!cubic) return vector3Lerp(from, to, fraction);
  const pre = index > 0 ? vector3At(positions, index - 1) : from;
  const post = (index + 2) * FLOATS_PER_VERTEX < positions.length ? vector3At(positions, index + 2) : to;
  const axis = (k: keyof Vector3) => cubicInterpolatef(from[k], to[k], pre[k], post[k], fraction);
  return { x: axis('x'), y: axis('y'), z: axis('z') };
}

interface DividedSpan {
  span: Span;
  steps: Uint16Array;
}

function bakeOrientation(
  curve: Curve3DData,
  spans: DividedSpan[],
  positions: Float32Array,
  distances: Float32Array
) {
  const forwards = new Float32Array(positions.length);
  const tilts = new Float32Array(distances.length);
  setVector3At(forwards, 0, tangent(spans[0]!.span, 0));
  tilts[0] = curve.tilts[0] ?? 0;
  let index = 1;
  for (const [i, { span, steps }] of spans.entries()) {
    const from = curve.tilts[i] ?? 0;
    const to = curve.tilts[i + 1] ?? 0;
    for (const step of steps) {
      const t = step / STEPS;
      setVector3At(forwards, index, tangent(span, t));
      tilts[index++] = t === 1 ? to : lerpf(from, to, t);
    }
  }
  const ups = curve.upVectorEnabled ? transportUp(positions, forwards, distances) : null;
  const frameAt = (i: number) => lookingAt(vector3At(forwards, i), ups ? vector3At(ups, i) : UP);
  return (index: number, fraction: number) => ({
    basis: samplePosture(frameAt(index), frameAt(index + 1), fraction),
    tilt: lerpf(tilts[index]!, tilts[index + 1]!, fraction),
  });
}

export function bakeCurve3D(curve: Curve3DData): BakedCurve3D {
  const start = curve.points[0]?.position ?? ZERO;
  if (curve.points.length < 2)
    return {
      length: 0,
      pointCount: curve.points.length,
      samplePosition: (offset) => (Number.isFinite(offset) ? start : ZERO),
      sampleWithRotation: (offset) =>
        Number.isFinite(offset)
          ? { position: start, basis: IDENTITY_BASIS, tilt: curve.tilts[0] ?? 0 }
          : { position: ZERO, basis: IDENTITY_BASIS, tilt: 0 },
    };

  const spans: DividedSpan[] = [];
  const scratch: number[] = [];
  let pointCount = 1;
  for (let i = 1; i < curve.points.length; i++) {
    const a = curve.points[i - 1]!;
    const b = curve.points[i]!;
    const span = {
      start: a.position,
      out: vector3Add(a.position, a.out),
      into: vector3Add(b.position, b.in),
      end: b.position,
    };
    const steps = spanDivisions(span, curve.bakeInterval, scratch);
    spans.push({ span, steps });
    pointCount += steps.length;
  }

  const positions = new Float32Array(pointCount * FLOATS_PER_VERTEX);
  const distances = new Float32Array(pointCount);
  setVector3At(positions, 0, start);
  let previous = start;
  let index = 1;
  for (const { span, steps } of spans) {
    for (const step of steps) {
      const t = step / STEPS;
      const position = t === 1 ? span.end : evaluate(span, t, bezierInterpolatef);
      setVector3At(positions, index, position);
      distances[index] = f(distances[index - 1]! + distance(previous, position));
      previous = position;
      index++;
    }
  }

  const length = distances[distances.length - 1]!;
  const at = (offset: number) => intervalAt(distances, clamp(f(offset), 0, length));
  let orientation: ReturnType<typeof bakeOrientation> | undefined;
  return {
    length,
    pointCount,
    samplePosition(offset, cubic) {
      if (!Number.isFinite(offset)) return ZERO;
      const { index, fraction } = at(offset);
      return positionAt(positions, index, fraction, cubic);
    },
    sampleWithRotation(offset, cubic) {
      if (!Number.isFinite(offset)) return { position: ZERO, basis: IDENTITY_BASIS, tilt: 0 };
      if (!orientation) {
        orientation = bakeOrientation(curve, spans, positions, distances);
        // Every rotating follower now reads the same frames. Release the subdivision times.
        spans.length = 0;
      }
      const { index, fraction } = at(offset);
      return { position: positionAt(positions, index, fraction, cubic), ...orientation(index, fraction) };
    },
  };
}
