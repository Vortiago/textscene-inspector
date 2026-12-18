import { storedReal as f } from '../../../godot/math/real.js';

export type Float3 = [number, number, number];

/** @perFrame */
export function setFloat3(out: Float3, x: number, y: number, z: number): Float3 {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

/** @perFrame */
export function subtractInto(out: Float3, a: Float3, b: Float3): Float3 {
  return setFloat3(out, f(a[0] - b[0]), f(a[1] - b[1]), f(a[2] - b[2]));
}

/** @perFrame */
export function scaleInto(out: Float3, a: Float3, s: number): Float3 {
  return setFloat3(out, f(a[0] * s), f(a[1] * s), f(a[2] * s));
}

/** @perFrame */
export function crossInto(out: Float3, a: Float3, b: Float3): Float3 {
  return setFloat3(
    out,
    f(f(a[1] * b[2]) - f(b[1] * a[2])),
    f(f(a[2] * b[0]) - f(b[2] * a[0])),
    f(f(a[0] * b[1]) - f(b[0] * a[1]))
  );
}

/** @perFrame */
export function dot(a: Float3, b: Float3): number {
  return f(f(f(a[0] * b[0]) + f(a[1] * b[1])) + f(a[2] * b[2]));
}

/** @perFrame */
export function length(a: Float3): number {
  return f(Math.sqrt(f(f(f(a[0] * a[0]) + f(a[1] * a[1])) + f(a[2] * a[2]))));
}

/**
 * A zero vector gives NaN, which no later `length(v) > 0.0` test passes.
 * @perFrame
 */
export function normalizeInto(out: Float3, a: Float3): Float3 {
  const size = length(a);
  return setFloat3(out, f(a[0] / size), f(a[1] / size), f(a[2] / size));
}
