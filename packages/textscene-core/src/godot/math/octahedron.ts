import { clamp } from './math.js';
import { normalizedVector3 } from './vector.js';

const f = Math.fround;

const signOf = (value: number) => (value >= 0 ? 1 : -1);

/**
 * `Vector3::octahedron_encode` (`vector3.cpp:90`) in 32-bit floats: a direction as two lanes of 0 to 1.
 * @canonical Encode a direction as Godot's octahedron
 * @perFrame
 */
export function octahedronEncode(v: readonly number[]): [number, number] {
  const sum = f(f(Math.abs(v[0]!) + Math.abs(v[1]!)) + Math.abs(v[2]!));
  const nx = f(v[0]! / sum);
  const ny = f(v[1]! / sum);
  const isUpper = f(v[2]! / sum) >= 0;
  const foldedX = isUpper ? nx : f(f(1 - Math.abs(ny)) * signOf(nx));
  const foldedY = isUpper ? ny : f(f(1 - Math.abs(nx)) * signOf(ny));
  return [f(f(foldedX * 0.5) + 0.5), f(f(foldedY * 0.5) + 0.5)];
}

/** The y lane's least value, so a tangent's sign survives 16-bit storage (`vector3.cpp:116`). */
const TANGENT_BIAS = f(1 / 32767);

/**
 * `Vector3::octahedron_tangent_encode` (`vector3.cpp:115`): the sign of the binormal in the y lane.
 * @perFrame
 */
export function octahedronTangentEncode(v: readonly number[], sign: number): [number, number] {
  const encoded = octahedronEncode(v);
  const half = f(f(Math.max(encoded[1], TANGENT_BIAS) * 0.5) + 0.5);
  return [encoded[0], sign >= 0 ? half : f(1 - half)];
}

/**
 * `Vector3::octahedron_decode` (`vector3.cpp:106`) in 32-bit floats: two lanes of 0 to 1 as a unit direction.
 * @canonical Decode Godot's octahedron as a direction
 */
export function octahedronDecode(octahedron: readonly number[]): [number, number, number] {
  const x = f(f(octahedron[0]! * 2) - 1);
  const y = f(f(octahedron[1]! * 2) - 1);
  const z = f(f(1 - Math.abs(x)) - Math.abs(y));
  const t = clamp(-z, 0, 1);
  return normalizedVector3(f(x + (x >= 0 ? -t : t)), f(y + (y >= 0 ? -t : t)), z);
}
