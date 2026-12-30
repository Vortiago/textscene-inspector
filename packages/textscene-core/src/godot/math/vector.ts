/** Godot's vector types as plain components, for engine facts that import nothing. */

// Float arithmetic: each `f(...)` rounds as a C++ `float` operation does.
import { cubicInterpolateInTimef, lerpf, type KeyTimes } from './math.js';
import { storedReal as f } from './real.js';
import { atan2Real } from './realAtan2.js';
import { isEqualApproxf } from './realMath.js';

/** A point, a size or a direction: two components, as Godot's `Vector2` and `Vector2i` hold them. */
export interface Vector2 {
  x: number;
  y: number;
}

/** Godot's `Vector2.ZERO`. */
export const VECTOR2_ZERO: Readonly<Vector2> = Object.freeze({ x: 0, y: 0 });

/** A point, a size or a direction: three components, as Godot's `Vector3` and `Vector3i` hold them. */
export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

/** The components of a `Vector3`, in the order Godot indexes them (`v[0]`, `v[1]`, `v[2]`). */
export const VECTOR3_AXES = ['x', 'y', 'z'] as const;
export const VECTOR3_ZERO: Readonly<Vector3> = Object.freeze({ x: 0, y: 0, z: 0 });

/**
 * The floats of one 3D vertex in a flat array, as a `PackedVector3Array` or a line list holds them.
 *
 * @canonical The floats of a 3D vertex in a flat array
 */
export const FLOATS_PER_VERTEX = 3;

/** @canonical The floats of a line segment in a flat array of 3D vertices */
export const FLOATS_PER_SEGMENT = 2 * FLOATS_PER_VERTEX;

/** @canonical The floats of a triangle in a flat array of 3D vertices */
export const FLOATS_PER_TRIANGLE = 3 * FLOATS_PER_VERTEX;

/**
 * `Vector2::length_squared` (`core/math/vector2.h`) in `real_t` float. It is positive exactly when
 * {@link vector2Length} is, so a test for a non-zero vector needs no square root.
 *
 * @canonical A Vector2 length squared in float32
 * @perFrame
 */
export function vector2LengthSquared({ x, y }: Vector2): number {
  return f(f(x * x) + f(y * y));
}

/**
 * `Vector2::length` (`core/math/vector2.cpp:44-46`) in `real_t` float.
 *
 * @canonical A Vector2 length in float32
 * @perFrame
 */
export function vector2Length(v: Vector2): number {
  return f(Math.sqrt(vector2LengthSquared(v)));
}

/**
 * `Vector2::operator+` (`core/math/vector2.h`) in `real_t` float.
 *
 * @canonical A Vector2 sum in float32
 * @perFrame
 */
export function vector2Add(a: Vector2, b: Vector2): Vector2 {
  return { x: f(a.x + b.x), y: f(a.y + b.y) };
}

/**
 * `Vector2::operator==` (`core/math/vector2.h`): whether each component is equal.
 *
 * @canonical A Vector2 component-wise equality
 */
export function vector2Equals(a: Vector2, b: Vector2): boolean {
  return a.x === b.x && a.y === b.y;
}

/**
 * `Vector2::max` (`core/math/vector2.h`): the larger of each component.
 *
 * @canonical A Vector2 component-wise maximum
 */
export function vector2Max(a: Vector2, b: Vector2): Vector2 {
  return { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };
}

/**
 * `Vector2::operator-` (`core/math/vector2.h`) in `real_t` float.
 *
 * @canonical A Vector2 difference in float32
 * @perFrame
 */
export function vector2Sub(a: Vector2, b: Vector2): Vector2 {
  return { x: f(a.x - b.x), y: f(a.y - b.y) };
}

/**
 * `Vector2::operator*` by a `real_t` (`core/math/vector2.h:239`) in `real_t` float, the factor already a `real_t`.
 *
 * @canonical A Vector2 times a scalar in float32
 * @perFrame
 */
export function vector2Scaled({ x, y }: Vector2, factor: number): Vector2 {
  return { x: f(x * factor), y: f(y * factor) };
}

/**
 * `Vector2::dot` (`core/math/vector2.h`) in `real_t` float.
 *
 * @canonical A Vector2 dot product in float32
 */
export function vector2Dot(a: Vector2, b: Vector2): number {
  return f(f(a.x * b.x) + f(a.y * b.y));
}

/**
 * `Vector2::cross` (`core/math/vector2.h`) in `real_t` float: the z of the 3D cross product.
 *
 * @canonical A Vector2 cross product in float32
 */
export function vector2Cross(a: Vector2, b: Vector2): number {
  return f(f(a.x * b.y) - f(a.y * b.x));
}

/**
 * `Vector2::orthogonal` (`core/math/vector2.h:177-179`): `(y, -x)`, the vector turned a quarter
 * clockwise on a screen whose Y runs down.
 *
 * @canonical A Vector2 turned a quarter turn
 */
export function vector2Orthogonal({ x, y }: Vector2): Vector2 {
  return { x: y, y: -x };
}

/**
 * `Vector2::distance_to` (`core/math/vector2.cpp:72-74`) in `real_t` float.
 *
 * @canonical The distance between two Vector2 in float32
 */
export function vector2DistanceTo(a: Vector2, b: Vector2): number {
  return vector2Length(vector2Sub(a, b));
}

/**
 * `Vector2::lerp` (`core/math/vector2.cpp:273-278`): `Math::lerp` of each axis, see {@link lerpf}.
 *
 * @canonical A Vector2 linear interpolation in float32
 */
export function vector2Lerp(from: Vector2, to: Vector2, weight: number): Vector2 {
  return { x: lerpf(from.x, to.x, weight), y: lerpf(from.y, to.y, weight) };
}

/**
 * `Vector2::normalize` (`vector2.cpp:52-59`) in `real_t` float: an underflowing length keeps the vector.
 *
 * @canonical A unit vector
 * @perFrame
 */
export function normalizedVector2({ x, y }: Vector2): Vector2 {
  return normalizeVector2Into({ x: 0, y: 0 }, x, y);
}

/**
 * {@link normalizedVector2} of `(x, y)` written into `out`, for a loop that allocates nothing.
 * @perFrame
 */
export function normalizeVector2Into(out: Vector2, x: number, y: number): Vector2 {
  const lengthSquared = f(f(x * x) + f(y * y));
  if (lengthSquared === 0) {
    out.x = x;
    out.y = y;
    return out;
  }
  const length = f(Math.sqrt(lengthSquared));
  out.x = f(x / length);
  out.y = f(y / length);
  return out;
}

const isEqualApproxStored = (a: number, b: number) => isEqualApproxf(f(a), f(b));

/**
 * `v == Vector3()` (vector3.h:476): exact, so a `-0` component counts as zero.
 *
 * @canonical Whether a Vector3 is exactly the zero vector
 * @perFrame
 */
export function vector3IsZero({ x, y, z }: Vector3): boolean {
  return x === 0 && y === 0 && z === 0;
}

/**
 * `Vector2::is_equal_approx` (vector2.cpp:193-195): each stored component by the float `is_equal_approx`.
 *
 * @canonical Two Vector2 values equal within Godot's tolerance
 */
export function vector2IsEqualApprox(a: Vector2, b: Vector2): boolean {
  return isEqualApproxStored(a.x, b.x) && isEqualApproxStored(a.y, b.y);
}

/**
 * `Vector3::is_equal_approx` (vector3.cpp:141): each stored component by the float `is_equal_approx`.
 *
 * @canonical Two Vector3 values equal within Godot's tolerance
 */
export function vector3IsEqualApprox(a: Vector3, b: Vector3): boolean {
  return isEqualApproxStored(a.x, b.x) && isEqualApproxStored(a.y, b.y) && isEqualApproxStored(a.z, b.z);
}

/**
 * `Vector3::normalize` (`core/math/vector3.h:548-558`) in `real_t` float: a zero vector stays zero.
 *
 * @canonical A unit vector
 * @perFrame
 */
export function normalizedVector3(x: number, y: number, z: number): [number, number, number] {
  const unit = vector3NormalizeInto(normalizeScratch, x, y, z);
  return [unit.x, unit.y, unit.z];
}

/** Scratch for `normalizedVector3`, overwritten by every call. */
const normalizeScratch: Vector3 = { x: 0, y: 0, z: 0 };

/**
 * {@link normalizedVector3} written into `out`, for a loop that allocates nothing.
 * @perFrame
 */
export function vector3NormalizeInto(out: Vector3, x: number, y: number, z: number): Vector3 {
  const lengthSquared = vector3LengthSquared(x, y, z);
  if (lengthSquared === 0) return vector3Set(out, 0, 0, 0);
  const length = f(Math.sqrt(lengthSquared));
  return vector3Set(out, f(x / length), f(y / length), f(z / length));
}

/**
 * Writes `x`, `y` and `z` into `out`.
 * @perFrame
 */
export function vector3Set(out: Vector3, x: number, y: number, z: number): Vector3 {
  out.x = x;
  out.y = y;
  out.z = z;
  return out;
}

/** @canonical Normalize a Vector3 into a fresh Vector3 */
export function vector3Unit({ x, y, z }: Vector3): Vector3 {
  return vector3NormalizeInto({ ...VECTOR3_ZERO }, x, y, z);
}

/**
 * @canonical Dot product of two Vector3 objects
 * @perFrame
 */
export function vector3DotOf(a: Vector3, b: Vector3): number {
  return vector3DotComponents(a.x, a.y, a.z, b.x, b.y, b.z);
}

/** @canonical Cross product of two Vector3 objects into a fresh Vector3 */
export function vector3CrossOf(a: Vector3, b: Vector3): Vector3 {
  return vector3CrossInto({ ...VECTOR3_ZERO }, a, b);
}

type Components3 = readonly [number, number, number];

/**
 * `Vector3::dot` (`core/math/vector3.h`) in `real_t` float, the products summed in order.
 * @perFrame
 */
export function vector3Dot(a: Components3, b: Components3): number {
  return vector3DotComponents(a[0], a[1], a[2], b[0], b[1], b[2]);
}

/**
 * {@link vector3Dot} of `(ax, ay, az)` and `(bx, by, bz)`, for a caller that holds no tuple, such as
 * a basis column.
 *
 * @canonical A Vector3 dot product in float32
 *   `vector3Dot` over tuples, `vector3DotComponents` over six components, one rounding chain.
 * @perFrame
 */
export function vector3DotComponents(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  return f(f(f(ax * bx) + f(ay * by)) + f(az * bz));
}

/**
 * `Vector3::cross` (`core/math/vector3.h`) in `real_t` float.
 * @perFrame
 */
export function vector3Cross(a: Components3, b: Components3): [number, number, number] {
  const cross = vector3CrossInto(crossScratch, asVector3(a), asVector3(b));
  return [cross.x, cross.y, cross.z];
}

/** Scratch for `vector3Cross`, overwritten by every call. */
const crossScratch: Vector3 = { x: 0, y: 0, z: 0 };

function asVector3(components: Components3): Vector3 {
  return { x: components[0], y: components[1], z: components[2] };
}

/**
 * {@link vector3Cross} written into `out`, for a loop that allocates nothing. `out` may be `a` or `b`.
 *
 * @canonical A Vector3 cross product in float32, written in place
 * @perFrame
 */
export function vector3CrossInto(out: Vector3, a: Vector3, b: Vector3): Vector3 {
  return vector3Set(
    out,
    f(f(a.y * b.z) - f(a.z * b.y)),
    f(f(a.z * b.x) - f(a.x * b.z)),
    f(f(a.x * b.y) - f(a.y * b.x))
  );
}

/** `Vector3::maxf` (`core/math/vector3.h:105-107`): each component raised to at least `floor`. */
export function vector3Maxf({ x, y, z }: Vector3, floor: number): Vector3 {
  return { x: Math.max(x, floor), y: Math.max(y, floor), z: Math.max(z, floor) };
}

/**
 * `Vector3::length` (`core/math/vector3.h:532-538`) in `real_t` float.
 * @perFrame
 */
export function vector3Length(x: number, y: number, z: number): number {
  return f(Math.sqrt(vector3LengthSquared(x, y, z)));
}

/**
 * `Vector3::length_squared` (`core/math/vector3.h`) in `real_t` float. The squares sum in order, so
 * a permuted vector can round to another length, as in Godot.
 *
 * @canonical A Vector3 length squared in float32
 * @perFrame
 */
export function vector3LengthSquared(x: number, y: number, z: number): number {
  return vector3DotComponents(x, y, z, x, y, z);
}

/**
 * `Vector3::operator+` (`core/math/vector3.h`) in `real_t` float.
 * @perFrame
 */
export function vector3Add(a: Vector3, b: Vector3): Vector3 {
  return { x: f(a.x + b.x), y: f(a.y + b.y), z: f(a.z + b.z) };
}

/** `Vector3::operator-` (`core/math/vector3.h`) in `real_t` float. */
export function vector3Sub(a: Vector3, b: Vector3): Vector3 {
  return { x: f(a.x - b.x), y: f(a.y - b.y), z: f(a.z - b.z) };
}

/**
 * `Vector3::operator*` by a scalar (`core/math/vector3.h`) in `real_t` float.
 * @perFrame
 */
export function vector3Scaled({ x, y, z }: Vector3, factor: number): Vector3 {
  return { x: f(x * factor), y: f(y * factor), z: f(z * factor) };
}

/**
 * `Vector3::operator*` by a vector (`core/math/vector3.h`) in `real_t` float.
 * @perFrame
 */
export function vector3Mul(a: Vector3, b: Vector3): Vector3 {
  return { x: f(a.x * b.x), y: f(a.y * b.y), z: f(a.z * b.z) };
}

/** `Vector3::operator/` by a vector (`core/math/vector3.h`) in `real_t` float. */
export function vector3Div(a: Vector3, b: Vector3): Vector3 {
  return { x: f(a.x / b.x), y: f(a.y / b.y), z: f(a.z / b.z) };
}

/**
 * `Vector3::lerp` (`core/math/vector3.h`) in `real_t` float: each component moves `weight` of the way.
 *
 * @canonical A Vector3 between two others
 * @perFrame
 */
export function vector3Lerp(from: Vector3, to: Vector3, weight: number): Vector3 {
  return {
    x: lerpf(from.x, to.x, weight),
    y: lerpf(from.y, to.y, weight),
    z: lerpf(from.z, to.z, weight),
  };
}

/**
 * `Vector3::cubic_interpolate_in_time` (`core/math/vector3.h:314-320`): each component through
 * `cubicInterpolateInTimef`, from `from` to `to` with `pre` and `post` as the keys around them.
 * `toT`, `preT` and `postT` are the times of `to`, `pre` and `post` counted from `from`.
 *
 * @canonical A Vector3 on a cubic through keys at uneven times
 */
export function vector3CubicInterpolateInTime(
  from: Vector3,
  to: Vector3,
  pre: Vector3,
  post: Vector3,
  weight: number,
  { toT, preT, postT }: KeyTimes
): Vector3 {
  const axis = (component: 'x' | 'y' | 'z') =>
    cubicInterpolateInTimef(
      from[component],
      to[component],
      pre[component],
      post[component],
      weight,
      toT,
      preT,
      postT
    );
  return { x: axis('x'), y: axis('y'), z: axis('z') };
}

// vector2.cpp:80
/** @canonical The signed angle between two Vector2 directions */
export function vector2AngleTo(from: Vector2, to: Vector2): number {
  return atan2Real(vector2Cross(from, to), vector2Dot(from, to));
}
