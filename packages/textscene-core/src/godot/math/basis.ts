/**
 * `Basis` (`core/math/basis.cpp`) over the nine components of a `Transform3D` literal. The writer
 * emits `m3.rows[i][j]` before the origin (`variant_parser.cpp:2114-2121`), so they are row-major
 * and column `i` is `(n[i], n[i + 3], n[i + 6])`. Here, not beside a rule: several unrelated
 * warnings (`Light3D`, `XROrigin3D`, `OpenXRCompositionLayer`, `RigidBody3D`) ask these questions.
 */

// Float arithmetic: each `f(...)` rounds as a C++ `float` operation does.
import { storedReal as f } from './real.js';
import { basisDeterminant, isEqualApprox, isUnitWithinEpsilon, isZeroApprox, sign } from './math.js';
import { QUATERNION_IDENTITY, type Quaternion } from './quaternion.js';
import {
  normalizedVector3,
  vector3Dot,
  vector3DotComponents,
  vector3Length,
  vector3Scaled,
  vector3NormalizeInto,
  vector3Set,
  type Vector3,
} from './vector.js';

/** The nine row-major components of a serialised `Basis`. */
export type BasisComponents = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export type Triple = [number, number, number];

/**
 * `Basis()`, the identity. Frozen, since every caller shares it: a basis written in place copies it
 * with {@link basisCopy}.
 *
 * @canonical The identity basis
 */
export const IDENTITY_BASIS: BasisComponents = Object.freeze<BasisComponents>([1, 0, 0, 0, 1, 0, 0, 0, 1]);

/** Column `index` of the basis, the vector `Basis::get_column` returns. */
export function basisColumn(n: BasisComponents, index: number): Triple {
  return [n[index]!, n[index + 3]!, n[index + 6]!];
}

// basis.h:343-348
/** @canonical Transform a direction by the transpose of a Basis */
export function basisXformInvVector(n: BasisComponents, { x, y, z }: Readonly<Vector3>): Vector3 {
  return {
    x: vector3DotComponents(n[0], n[3], n[6], x, y, z),
    y: vector3DotComponents(n[1], n[4], n[7], x, y, z),
    z: vector3DotComponents(n[2], n[5], n[8], x, y, z),
  };
}

/** A basis a loop writes in place, as Godot's own methods do. */
export type MutableBasis = [number, number, number, number, number, number, number, number, number];

/**
 * {@link basisColumn} written into `out`, for a loop that allocates nothing.
 *
 * @canonical A Basis column read and written in place
 *   `basisColumnInto` reads `Basis::get_column`, `basisSetColumn` writes `Basis::set_column`.
 * @perFrame
 */
export function basisColumnInto(out: Vector3, n: BasisComponents, index: number): Vector3 {
  return vector3Set(out, n[index]!, n[index + 3]!, n[index + 6]!);
}

/**
 * `Basis::set_column(index, v)` writes `v` into column `index` of `n`.
 * @perFrame
 */
export function basisSetColumn(n: MutableBasis, index: number, v: Vector3): void {
  n[index] = v.x;
  n[index + 3] = v.y;
  n[index + 6] = v.z;
}

/**
 * Copies the nine components of `from` into `out`, for a basis written in place.
 *
 * @canonical A Basis copied into one written in place
 * @perFrame
 */
export function basisCopy(out: MutableBasis, from: BasisComponents): MutableBasis {
  for (let i = 0; i < 9; i++) out[i] = from[i]!;
  return out;
}

/**
 * `Basis::orthonormalized` (`basis.cpp:74-78`): a copy through {@link basisOrthonormalize}.
 * @canonical A basis made orthonormal, column by column
 * @perFrame
 */
export function basisOrthonormalized(n: BasisComponents): BasisComponents {
  return basisOrthonormalize(basisCopy([0, 0, 0, 0, 0, 0, 0, 0, 0], n));
}

/** Scratch for `basisOrthonormalize`, overwritten by every call. */
const unitColumn: Vector3 = { x: 0, y: 0, z: 0 };

/**
 * `Basis::orthonormalize` (`basis.cpp:56-72`) in place: Gram-Schmidt over the columns, which drops
 * the scale and the shear. Each column reads the ones already written, as Godot's does.
 * @perFrame
 */
export function basisOrthonormalize(n: MutableBasis): MutableBasis {
  writeUnitColumn(n, 0, n[0], n[3], n[6]);
  const xDotY = columnDot(n, 0, 1);
  writeUnitColumn(n, 1, f(n[1] - f(n[0] * xDotY)), f(n[4] - f(n[3] * xDotY)), f(n[7] - f(n[6] * xDotY)));
  const xDotZ = columnDot(n, 0, 2);
  const yDotZ = columnDot(n, 1, 2);
  writeUnitColumn(
    n,
    2,
    f(f(n[2] - f(n[0] * xDotZ)) - f(n[1] * yDotZ)),
    f(f(n[5] - f(n[3] * xDotZ)) - f(n[4] * yDotZ)),
    f(f(n[8] - f(n[6] * xDotZ)) - f(n[7] * yDotZ))
  );
  return n;
}

/** `get_column(i).dot(get_column(j))` in `real_t` float. */
function columnDot(n: BasisComponents, i: number, j: number): number {
  return vector3DotComponents(n[i]!, n[i + 3]!, n[i + 6]!, n[j]!, n[j + 3]!, n[j + 6]!);
}

function writeUnitColumn(n: MutableBasis, index: number, x: number, y: number, z: number): void {
  basisSetColumn(n, index, vector3NormalizeInto(unitColumn, x, y, z));
}

/**
 * `Basis::determinant` of `n`, with the nine components `basisDeterminant` takes.
 *
 * @canonical Determinant of a row-major basis
 * @perFrame
 */
export function basisDeterminantOf(n: BasisComponents): number {
  return basisDeterminant(n[0], n[1], n[2], n[3], n[4], n[5], n[6], n[7], n[8]);
}

/** `Basis::get_scale_abs()` (basis.cpp:287-292): the three column magnitudes, unsigned. */
export function basisGetScaleAbs(n: BasisComponents): [number, number, number] {
  return [vector3Length(n[0], n[3], n[6]), vector3Length(n[1], n[4], n[7]), vector3Length(n[2], n[5], n[8])];
}

/**
 * `Basis::get_scale()` (basis.cpp:321-322): `SIGN(determinant()) * get_scale_abs()`, which every
 * unit-scale configuration warning reads. `SIGN` is three-valued (typedefs.h:123-126), so a
 * mirrored basis scales to (-1, -1, -1) and a degenerate one to (0, 0, 0). A NaN determinant also
 * signs as 0, which leaves the NaN axis NaN and the others exact 0.
 * @perFrame
 */
export function basisGetScale(n: BasisComponents): [number, number, number] {
  const detSign = sign(basisDeterminantOf(n));
  const abs = basisGetScaleAbs(n);
  return [detSign * abs[0], detSign * abs[1], detSign * abs[2]];
}

/**
 * Whether `get_scale()` is `(1, 1, 1)` by `Vector3::is_equal_approx` (vector3.cpp:141-143), in the
 * engine's operand order: the tolerance is relative to the left operand. An `inf` or NaN axis is
 * not unit, as in Godot, so callers read a basis carrying `inf`/`nan` rather than refuse it.
 */
export function basisHasUnitScale(n: BasisComponents): boolean {
  return basisGetScale(n).every((axis) => isEqualApprox(axis, 1));
}

/**
 * `Basis::is_orthonormal()` (basis.cpp:103-107): every column of unit length squared, every pair
 * perpendicular. The square, not the length: the two differ once a tolerance is involved.
 * @perFrame
 */
export function basisIsOrthonormal(n: BasisComponents): boolean {
  const x = basisColumn(n, 0);
  const y = basisColumn(n, 1);
  const z = basisColumn(n, 2);
  return (
    isEqualApprox(vector3Dot(x, x), 1) &&
    isEqualApprox(vector3Dot(y, y), 1) &&
    isEqualApprox(vector3Dot(z, z), 1) &&
    isZeroApprox(vector3Dot(x, y)) &&
    isZeroApprox(vector3Dot(x, z)) &&
    isZeroApprox(vector3Dot(y, z))
  );
}

/**
 * `Basis::invert` (`core/math/basis.cpp:38-54`) in `real_t` float, each step rounded in Godot's
 * order. The editor build checks the determinant (`MATH_CHECKS`, `math_defs.h:55-57`) and returns
 * early, so a singular basis stays as it is.
 * @perFrame
 */
export function basisInvert(n: BasisComponents): BasisComponents {
  const co0 = cofac(n, 1, 1, 2, 2);
  const co1 = cofac(n, 1, 2, 2, 0);
  const co2 = cofac(n, 1, 0, 2, 1);
  const determinant = f(f(f(n[0] * co0) + f(n[1] * co1)) + f(n[2] * co2));
  if (determinant === 0) return n;
  const s = f(1 / determinant);
  return [
    f(co0 * s),
    f(cofac(n, 0, 2, 2, 1) * s),
    f(cofac(n, 0, 1, 1, 2) * s),
    f(co1 * s),
    f(cofac(n, 0, 0, 2, 2) * s),
    f(cofac(n, 0, 2, 1, 0) * s),
    f(co2 * s),
    f(cofac(n, 0, 1, 2, 0) * s),
    f(cofac(n, 0, 0, 1, 1) * s),
  ];
}

/**
 * `cofac(row1, col1, row2, col2)` of `Basis::invert` (`basis.cpp:35-36`).
 * @perFrame
 */
function cofac(n: BasisComponents, row1: number, col1: number, row2: number, col2: number): number {
  return f(f(n[row1 * 3 + col1]! * n[row2 * 3 + col2]!) - f(n[row1 * 3 + col2]! * n[row2 * 3 + col1]!));
}

/**
 * `Basis::operator*` (`basis.h:281-286`): each component is `tdot` of the right over the left's row.
 *
 * @canonical A Basis product and a Basis from a quaternion and a scale
 *   `basisMultiply`, `basisFromQuaternion` and `basisFromQuaternionScale`, in float32 as Godot rounds.
 * @perFrame
 */
export function basisMultiply(left: BasisComponents, right: BasisComponents): BasisComponents {
  const product: MutableBasis = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 9; i++) {
    const row = Math.floor(i / 3);
    const col = i % 3;
    product[i] = f(
      f(f(right[col]! * left[3 * row]!) + f(right[3 + col]! * left[3 * row + 1]!)) +
        f(right[6 + col]! * left[3 * row + 2]!)
    );
  }
  return product;
}

/**
 * The basis whose column `i` points along column `i` of `directions` and has the length of column `i`
 * of `lengths`, the column rule of `RemoteTransform3D::_update_remote` (`remote_transform_3d.cpp:78-89`):
 * `directions.get_column(i).normalized() * lengths.get_column(i).length()`. A shear or a mirror in
 * either basis stays in the column it sits in.
 */
export function basisColumnsAlong(directions: BasisComponents, lengths: BasisComponents): BasisComponents {
  const [x, y, z] = [0, 1, 2].map((i) => {
    const [dx, dy, dz] = normalizedVector3(...basisColumn(directions, i));
    return vector3Scaled({ x: dx, y: dy, z: dz }, vector3Length(...basisColumn(lengths, i)));
  }) as [Vector3, Vector3, Vector3];
  return basisFromColumns(x, y, z);
}

/**
 * The basis whose columns are `x`, `y` and `z`, as `Basis(x, y, z)` builds it.
 *
 * @canonical Basis from three column vectors
 * @perFrame
 */
export function basisFromColumns(x: Vector3, y: Vector3, z: Vector3): BasisComponents {
  return [x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z];
}

/**
 * The basis of a column-major 4x4 matrix, such as three's `Matrix4`, in a `Transform3D` literal's order.
 * @perFrame
 */
export function basisOfMatrix4({ elements: e }: { readonly elements: ArrayLike<number> }): BasisComponents {
  return [e[0]!, e[4]!, e[8]!, e[1]!, e[5]!, e[9]!, e[2]!, e[6]!, e[10]!];
}

/**
 * The basis whose row-major component `i` is `component(i)`.
 * @perFrame
 */
export function basisFrom(component: (i: number) => number): BasisComponents {
  return [
    component(0),
    component(1),
    component(2),
    component(3),
    component(4),
    component(5),
    component(6),
    component(7),
    component(8),
  ];
}

/** The scale basis of `x`, `y` and `z`, each held in float32. */
export function basisDiagonal(x: number, y: number, z: number): BasisComponents {
  return [f(x), 0, 0, 0, f(y), 0, 0, 0, f(z)];
}

/** `Basis::set_quaternion` (`basis.cpp:828-838`). It divides by the squared length, so any length turns. */
export function basisFromQuaternion({ x: qx, y: qy, z: qz, w: qw }: Quaternion): BasisComponents {
  const [x, y, z, w] = [qx, qy, qz, qw].map(f) as [number, number, number, number];
  const d = f(f(f(f(x * x) + f(y * y)) + f(z * z)) + f(w * w));
  const s = f(2 / d);
  const xs = f(x * s);
  const ys = f(y * s);
  const zs = f(z * s);
  const [wx, wy, wz] = [f(w * xs), f(w * ys), f(w * zs)];
  const [xx, xy, xz] = [f(x * xs), f(x * ys), f(x * zs)];
  const [yy, yz, zz] = [f(y * ys), f(y * zs), f(z * zs)];
  return [
    f(1 - f(yy + zz)),
    f(xy - wz),
    f(xz + wy),
    f(xy + wz),
    f(1 - f(xx + zz)),
    f(yz - wx),
    f(xz - wy),
    f(yz + wx),
    f(1 - f(xx + yy)),
  ];
}

/**
 * `Basis::set_quaternion_scale` (`basis.cpp:880-883`): the diagonal of `scale`, rotated by the
 * quaternion, so each column of the rotation takes its axis's scale.
 */
export function basisFromQuaternionScale(rotation: Quaternion, scale: Vector3): BasisComponents {
  return basisMultiply(basisFromQuaternion(rotation), basisDiagonal(scale.x, scale.y, scale.z));
}

/** `Basis::is_rotation` (basis.cpp:129): conformal, with a determinant within `UNIT_EPSILON` of 1. */
function basisIsRotation(n: BasisComponents): boolean {
  const [x, y, z] = [0, 1, 2].map((index) => basisColumn(n, index));
  const xLengthSquared = vector3Dot(x!, x!);
  const isConformal =
    isEqualApprox(xLengthSquared, vector3Dot(y!, y!)) &&
    isEqualApprox(xLengthSquared, vector3Dot(z!, z!)) &&
    isZeroApprox(vector3Dot(x!, y!)) &&
    isZeroApprox(vector3Dot(x!, z!)) &&
    isZeroApprox(vector3Dot(y!, z!));
  const determinant = basisDeterminantOf(n);
  return isConformal && isUnitWithinEpsilon(determinant);
}

/** `Basis::get_quaternion` (basis.cpp:714): MATH_CHECKS in the editor gives `Quaternion()` off rotations. */
export function basisGetQuaternion(n: BasisComponents): Quaternion {
  return basisIsRotation(n) ? rotationQuaternion(n) : QUATERNION_IDENTITY;
}

function rotationQuaternion(n: BasisComponents): Quaternion {
  const at = (row: number, col: number): number => n[row * 3 + col]!;
  const trace = f(f(at(0, 0) + at(1, 1)) + at(2, 2));
  if (trace > 0) {
    const root = f(Math.sqrt(f(trace + 1)));
    const scale = f(0.5 / root);
    return {
      x: f(f(at(2, 1) - at(1, 2)) * scale),
      y: f(f(at(0, 2) - at(2, 0)) * scale),
      z: f(f(at(1, 0) - at(0, 1)) * scale),
      w: f(root * 0.5),
    };
  }
  const i = at(0, 0) < at(1, 1) ? (at(1, 1) < at(2, 2) ? 2 : 1) : at(0, 0) < at(2, 2) ? 2 : 0;
  const j = (i + 1) % 3;
  const k = (i + 2) % 3;
  const root = f(Math.sqrt(f(f(f(at(i, i) - at(j, j)) - at(k, k)) + 1)));
  const scale = f(0.5 / root);
  const result = [0, 0, 0, 0];
  result[i] = f(root * 0.5);
  result[3] = f(f(at(k, j) - at(j, k)) * scale);
  result[j] = f(f(at(j, i) + at(i, j)) * scale);
  result[k] = f(f(at(k, i) + at(i, k)) * scale);
  return { x: result[0]!, y: result[1]!, z: result[2]!, w: result[3]! };
}

/**
 * `Basis::get_rotation_quaternion` (`basis.cpp:399-411`): the rotation of a basis that also scales.
 * The basis is made orthonormal, and a mirrored one is negated into a proper rotation.
 *
 * @canonical The rotation quaternion of a basis
 */
export function basisGetRotationQuaternion(n: BasisComponents): Quaternion {
  const orthonormal = basisOrthonormalized(n);
  const [a, b, c, d, e, g, h, i, j] = orthonormal;
  return basisGetQuaternion(
    basisDeterminantOf(orthonormal) < 0 ? [-a, -b, -c, -d, -e, -g, -h, -i, -j] : orthonormal
  );
}
