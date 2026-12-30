/**
 * `Transform2D` (`core/math/transform_2d.h`) as six numbers, +Y down. The linter's global-transform
 * verdicts and the previewer's 2D placement build a Node2D's local transform, compose a chain,
 * invert it and read its scale through these functions, so a static verdict and a drawn position
 * cannot disagree.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */

import { isZeroApprox, lerpAngle, sign } from './math.js';
import { atan2Real } from './realAtan2.js';
import { storedReal as f } from './real.js';
import { acosf, cosf, isEqualApproxf, sinf } from './realMath.js';
import { normalizedVector2, vector2Length, vector2Lerp, type Vector2 } from './vector.js';

/**
 * `columns[0] = (a, b)` is the x axis, `columns[1] = (c, d)` the y axis and `columns[2] = (tx, ty)`
 * the origin, so a point maps to `(a*x + c*y + tx, b*x + d*y + ty)`.
 */
export interface Transform2DColumns {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly tx: number;
  readonly ty: number;
}

/** A {@link Transform2DColumns} an `Into` function writes, owned by its caller. */
export type MutableTransform2D = { -readonly [K in keyof Transform2DColumns]: number };

/**
 * A new identity the caller owns, for the `out` of an `Into` function.
 * @perFrame
 */
export function mutableTransform2D(): MutableTransform2D {
  return { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
}

export const TRANSFORM2D_IDENTITY: Transform2DColumns = Object.freeze({
  a: 1,
  b: 0,
  c: 0,
  d: 1,
  tx: 0,
  ty: 0,
});

/**
 * `Transform2D(rot, scale, skew, pos)` (`transform_2d.cpp:107-113`) in `real_t` float (`node_2d.cpp:135`).
 *
 * @canonical A Transform2D from its rotation, scale, skew and origin in float32
 */
export function transform2DFromParts(
  rotation: number,
  scale: { readonly x: number; readonly y: number },
  skew: number,
  position: { readonly x: number; readonly y: number }
): Transform2DColumns {
  return transform2DFromPartsInto(mutableTransform2D(), rotation, scale, skew, position);
}

/**
 * {@link transform2DFromParts} written into `out`, for a loop that allocates nothing.
 *
 * @canonical A Transform2D from its rotation, scale, skew and origin in float32, written in place
 * @perFrame
 */
export function transform2DFromPartsInto(
  out: MutableTransform2D,
  rotation: number,
  scale: { readonly x: number; readonly y: number },
  skew: number,
  position: { readonly x: number; readonly y: number }
): MutableTransform2D {
  const skewed = f(f(rotation) + f(skew));
  const sx = f(scale.x);
  const sy = f(scale.y);
  return assignTransform2D(
    out,
    f(cosf(rotation) * sx),
    f(sinf(rotation) * sx),
    f(-sinf(skewed) * sy),
    f(cosf(skewed) * sy),
    f(position.x),
    f(position.y)
  );
}

/**
 * `Transform2D::operator*` (`transform_2d.cpp:198-218`) in `real_t` float: `parent * local`, which
 * maps a point through `local`, then `parent`, as `CanvasItem::get_global_transform()` composes a
 * chain, each multiply and add rounded as C++ rounds a `float`.
 *
 * @canonical A Transform2D product in float32
 * @perFrame
 */
export function multiplyTransform2D(
  parent: Transform2DColumns,
  local: Transform2DColumns
): Transform2DColumns {
  return multiplyTransform2DInto(mutableTransform2D(), parent, local);
}

/**
 * {@link multiplyTransform2D} written into `out`, for a loop that allocates nothing. `out` may be
 * `parent` or `local`.
 *
 * @canonical A Transform2D product in float32, written in place
 * @perFrame
 */
export function multiplyTransform2DInto(
  out: MutableTransform2D,
  parent: Transform2DColumns,
  local: Transform2DColumns
): MutableTransform2D {
  const a = f(f(parent.a * local.a) + f(parent.c * local.b));
  const b = f(f(parent.b * local.a) + f(parent.d * local.b));
  const c = f(f(parent.a * local.c) + f(parent.c * local.d));
  const d = f(f(parent.b * local.c) + f(parent.d * local.d));
  const tx = f(f(f(parent.a * local.tx) + f(parent.c * local.ty)) + parent.tx);
  const ty = f(f(f(parent.b * local.tx) + f(parent.d * local.ty)) + parent.ty);
  return assignTransform2D(out, a, b, c, d, tx, ty);
}

/**
 * Writes `t` into `out`, so a kept transform takes a new value with no allocation.
 * @perFrame
 */
export function copyTransform2DInto(out: MutableTransform2D, t: Transform2DColumns): MutableTransform2D {
  return assignTransform2D(out, t.a, t.b, t.c, t.d, t.tx, t.ty);
}

function assignTransform2D(
  out: MutableTransform2D,
  a: number,
  b: number,
  c: number,
  d: number,
  tx: number,
  ty: number
): MutableTransform2D {
  out.a = a;
  out.b = b;
  out.c = c;
  out.d = d;
  out.tx = tx;
  out.ty = ty;
  return out;
}

/**
 * `Transform2D::basis_xform` (`transform_2d.h`, `tdotx` and `tdoty`) in `real_t` float. Not
 * transform2DXform with a zero origin: adding +0 turns a -0 component into +0.
 *
 * @canonical A vector through a Transform2D basis in float32
 * @perFrame
 */
export function transform2DBasisXform(t: Transform2DColumns, v: Vector2): Vector2 {
  return transform2DBasisXformInto({ x: 0, y: 0 }, t, v);
}

/**
 * {@link transform2DBasisXform} written into `out`, for a loop that allocates nothing. `out` may be `v`.
 *
 * @canonical A vector through a Transform2D basis in float32, written in place
 * @perFrame
 */
export function transform2DBasisXformInto(out: Vector2, t: Transform2DColumns, v: Vector2): Vector2 {
  const x = f(f(t.a * v.x) + f(t.c * v.y));
  out.y = f(f(t.b * v.x) + f(t.d * v.y));
  out.x = x;
  return out;
}

/**
 * `Transform2D::xform` (`transform_2d.h`, `tdotx` and `tdoty` plus the origin) in `real_t` float.
 *
 * @canonical A point through a Transform2D in float32
 * @perFrame
 */
export function transform2DXform(t: Transform2DColumns, v: Vector2): Vector2 {
  return transform2DXformInto({ x: 0, y: 0 }, t, v);
}

/**
 * {@link transform2DXform} written into `out`, for a loop that allocates nothing. `out` may be `v`.
 *
 * @canonical A point through a Transform2D in float32, written in place
 * @perFrame
 */
export function transform2DXformInto(out: Vector2, t: Transform2DColumns, v: Vector2): Vector2 {
  const x = f(f(f(t.a * v.x) + f(t.c * v.y)) + t.tx);
  out.y = f(f(f(t.b * v.x) + f(t.d * v.y)) + t.ty);
  out.x = x;
  return out;
}

/**
 * `Transform2D::affine_invert` (`transform_2d.cpp:48-66`) in `real_t` float. A singular transform,
 * such as a node scaled to zero, has none: the engine's `ERR_FAIL_COND` (`:51`, `MATH_CHECKS` only)
 * returns it unchanged. Each caller draws through that singular transform, so no answer is visible,
 * and this returns the identity for a zero or non-finite determinant to keep NaN out of the scene
 * graph.
 *
 * @canonical A Transform2D inverse in float32
 */
export function affineInverseTransform2D(t: Transform2DColumns): Transform2DColumns {
  const det = transform2DDeterminant(t);
  if (det === 0 || !Number.isFinite(det)) return TRANSFORM2D_IDENTITY;
  return affineInverseTransform2DInto(mutableTransform2D(), t);
}

/**
 * {@link affineInverseTransform2D} written into `out`, for a loop that allocates nothing. `out` may
 * be `t`. A singular `t` writes the identity.
 *
 * @canonical A Transform2D inverse in float32, written in place
 * @perFrame
 */
export function affineInverseTransform2DInto(
  out: MutableTransform2D,
  t: Transform2DColumns
): MutableTransform2D {
  const det = transform2DDeterminant(t);
  if (det === 0 || !Number.isFinite(det)) return assignTransform2D(out, 1, 0, 0, 1, 0, 0);
  return writeAffineInverse(out, t, det);
}

/**
 * `Transform2D::affine_inverse` (`transform_2d.cpp:48-66`): `MATH_CHECKS` keeps a singular `t` as it is.
 *
 * @canonical A Transform2D inverse in float32 with the engine's singular answer
 * @perFrame
 */
export function transform2DAffineInverse(t: Transform2DColumns): Transform2DColumns {
  const det = transform2DDeterminant(t);
  return det === 0 ? t : writeAffineInverse(mutableTransform2D(), t, det);
}

function writeAffineInverse(out: MutableTransform2D, t: Transform2DColumns, det: number): MutableTransform2D {
  const idet = f(1 / det);
  const a = f(t.d * idet);
  const b = f(t.b * -idet);
  const c = f(t.c * -idet);
  const d = f(t.a * idet);
  // `basis_xform` of `-origin`: no origin is added, so a -0 stays -0.
  const ox = -t.tx;
  const oy = -t.ty;
  return assignTransform2D(out, a, b, c, d, f(f(a * ox) + f(c * oy)), f(f(b * ox) + f(d * oy)));
}

/** `Transform2D::determinant()` (`transform_2d.cpp:258-260`) in float32: the signed area of the basis. */
export function transform2DDeterminant(t: Transform2DColumns): number {
  return f(f(t.a * t.d) - f(t.b * t.c));
}

/**
 * `Transform2D::get_scale()` (`transform_2d.cpp:115-118`): the x column's length, and the y
 * column's signed by the determinant. The engine's `SIGN` (`typedefs.h:123-126`), not `Math.sign`:
 * they differ on NaN, which a serialised `nan` puts into the determinant while the y column stays
 * finite. A zero determinant zeroes the signed half.
 */
export function transform2DGetScale(t: Transform2DColumns): { x: number; y: number } {
  return {
    x: vector2Length({ x: t.a, y: t.b }),
    y: f(sign(transform2DDeterminant(t)) * vector2Length({ x: t.c, y: t.d })),
  };
}

/**
 * `Transform2D::set_scale` (`transform_2d.cpp:120-125`): each axis keeps its direction at the length
 * `scale` names. The engine's `normalize` leaves a zero axis at zero, and the origin stays.
 */
export function transform2DSetScale(
  t: Transform2DColumns,
  scale: { x: number; y: number }
): Transform2DColumns {
  const x = normalizedVector2({ x: t.a, y: t.b });
  const y = normalizedVector2({ x: t.c, y: t.d });
  return {
    ...t,
    a: f(x.x * scale.x),
    b: f(x.y * scale.x),
    c: f(y.x * scale.y),
    d: f(y.y * scale.y),
  };
}

/**
 * `Transform2D::get_origin`: the origin column as a point.
 *
 * @canonical The origin of a Transform2D
 */
export function transform2DOrigin(t: Transform2DColumns): Vector2 {
  return { x: t.tx, y: t.ty };
}

/**
 * `Transform2D::get_rotation` (`transform_2d.cpp:82-84`) in `real_t` float: the angle of the x axis.
 *
 * @canonical The rotation of a Transform2D in float32
 */
export function transform2DGetRotation(t: Transform2DColumns): number {
  return atan2Real(t.b, t.a);
}

const HALF_PI_FLOAT = f(f(Math.PI) * 0.5);

/**
 * `Transform2D::get_skew` (`transform_2d.cpp:72-75`) in `real_t` float.
 *
 * @canonical The skew of a Transform2D in float32
 */
export function transform2DGetSkew(t: Transform2DColumns): number {
  const detSign = sign(transform2DDeterminant(t));
  const x = normalizedVector2({ x: t.a, y: t.b });
  const y = normalizedVector2({ x: t.c, y: t.d });
  const cosine = f(f(x.x * f(detSign * y.x)) + f(x.y * f(detSign * y.y)));
  return f(acosf(cosine) - HALF_PI_FLOAT);
}

/** `Transform2D::set_skew` (`transform_2d.cpp:77-80`) in float: the y axis turns, keeping its length. */
export function transform2DSetSkew(t: Transform2DColumns, skew: number): Transform2DColumns {
  const detSign = sign(transform2DDeterminant(t));
  const angle = f(HALF_PI_FLOAT + f(skew));
  const sin = f(Math.sin(angle));
  const cos = f(Math.cos(angle));
  const turned = normalizedVector2({ x: f(f(t.a * cos) - f(t.b * sin)), y: f(f(t.a * sin) + f(t.b * cos)) });
  const length = vector2Length({ x: t.c, y: t.d });
  return { ...t, c: f(f(detSign * turned.x) * length), d: f(f(detSign * turned.y) * length) };
}

/**
 * The position, rotation, scale and skew a Node2D reads from its transform
 * (`Node2D::_update_xform_values`, `node_2d.cpp:127-133`), in `real_t` float. It is the inverse of
 * {@link transform2DFromParts}.
 *
 * @canonical The Node2D values of a Transform2D
 */
export function transform2DDecompose(t: Transform2DColumns): {
  position: Vector2;
  rotation: number;
  scale: { x: number; y: number };
  skew: number;
} {
  return {
    position: transform2DOrigin(t),
    rotation: transform2DGetRotation(t),
    scale: transform2DGetScale(t),
    skew: transform2DGetSkew(t),
  };
}

/**
 * `Transform2D(rot, pos)` (`transform_2d.cpp:97-105`) in `real_t` float.
 *
 * @canonical A Transform2D from a rotation and an origin in float32
 */
export function transform2DFromRotation(rotation: number, origin: Vector2): Transform2DColumns {
  const cos = cosf(rotation);
  const sin = sinf(rotation);
  return { a: cos, b: sin, c: -sin, d: cos, tx: origin.x, ty: origin.y };
}

/**
 * `Transform2D::set_rotation` (`transform_2d.cpp:86-95`) in `real_t` float: the axes turn to
 * `rotation` and keep the scale `get_scale` reads, so a skew is dropped. The origin stays.
 *
 * @canonical A Transform2D turned to a rotation in float32
 */
export function transform2DSetRotation(t: Transform2DColumns, rotation: number): Transform2DColumns {
  return transform2DSetScale(
    transform2DFromRotation(f(rotation), transform2DOrigin(t)),
    transform2DGetScale(t)
  );
}

/**
 * `Transform2D::looking_at` (`transform_2d.cpp:191-196`) in `real_t` float: a transform at the
 * origin of `t` whose x axis points at `target`, with unit scale.
 */
export function transform2DLookingAt(t: Transform2DColumns, target: Vector2): Transform2DColumns {
  const facing = transform2DFromRotation(transform2DGetRotation(t), transform2DOrigin(t));
  const local = transform2DXform(transform2DAffineInverse(t), target);
  const scale = transform2DGetScale(t);
  const turn = atan2Real(f(local.y * scale.y), f(local.x * scale.x));
  return transform2DSetRotation(facing, f(transform2DGetRotation(facing) + turn));
}

/**
 * `Transform2D::interpolate_with` (`transform_2d.cpp:262-268`) in `real_t` float: the rotation and
 * the skew turn the short way, and the scale and the origin move on a line.
 */
export function transform2DInterpolateWith(
  from: Transform2DColumns,
  to: Transform2DColumns,
  weight: number
): Transform2DColumns {
  return transform2DFromParts(
    lerpAngle(transform2DGetRotation(from), transform2DGetRotation(to), weight),
    vector2Lerp(transform2DGetScale(from), transform2DGetScale(to), weight),
    lerpAngle(transform2DGetSkew(from), transform2DGetSkew(to), weight),
    vector2Lerp(transform2DOrigin(from), transform2DOrigin(to), weight)
  );
}

/** `Transform2D::is_conformal()` (`transform_2d.cpp:167-179`) in `real_t` float. */
export function transform2DIsConformal(t: Transform2DColumns): boolean {
  const { a, b, c, d } = t;
  const nonFlipped = isEqualApproxf(a, d) && isEqualApproxf(b, -c);
  const flipped = isEqualApproxf(a, -d) && isEqualApproxf(b, c);
  return nonFlipped || flipped;
}

/**
 * Whether the two axes are orthogonal, the zero-skew case of `Transform2D::get_skew()`
 * (`transform_2d.cpp:72-75`). Godot compares its cached `get_global_skew()` exactly against 0.0,
 * but this recomputes by another path, so `isZeroApprox` on the normalised dot product absorbs
 * `cos`/`sin` residue while a few degrees of real skew stay clear.
 */
export function transform2DHasZeroSkew(t: Transform2DColumns): boolean {
  const { a, b, c, d } = t;
  const len0 = Math.hypot(a, b);
  const len1 = Math.hypot(c, d);
  // `Vector2::normalize()` (`core/math/vector2.cpp:52-58`) leaves a zero vector at
  // `(0, 0)`, so `get_skew()` is exactly 0, where a division would give NaN. Godot
  // stays silent on skew here and below, though the zero-scale check trips.
  if (len0 === 0 || len1 === 0) return true;
  // Parallel non-zero axes: `get_skew()` multiplies by `SIGN(det)`, exactly 0
  // (`typedefs.h:123-126`). Exact, like `SIGN`: at `det == 1e-30` the sign is `+1`
  // and Godot reports skew.
  if (a * d - c * b === 0) return true;
  const normalizedDot = (a * c + b * d) / (len0 * len1);
  return isZeroApprox(normalizedDot);
}

/** Whether two transforms place a point identically, field for field. @perFrame */
export function equalTransform2D(p: Transform2DColumns, q: Transform2DColumns): boolean {
  return p.a === q.a && p.b === q.b && p.c === q.c && p.d === q.d && p.tx === q.tx && p.ty === q.ty;
}
