import { degToRad, degToRadf, radToDeg } from './math.js';
import { cosf, sinf } from './realMath.js';
import type { Vector2 } from './vector.js';

const f = Math.fround;

/** The sixteen real_t components column by column, as `(real_t *)columns` reads them. */
export type Matrix = number[];

export const IDENTITY: readonly number[] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/**
 * `Projection::get_fovy` (`projection.h:103-105`): float operands and answer, the steps in double.
 *
 * @canonical The vertical fov of a horizontal one
 */
export function getFovy(fovxDegrees: number, aspect: number): number {
  return f(radToDeg(Math.atan(f(aspect) * Math.tan(degToRadf(f(fovxDegrees)) * 0.5)) * 2));
}

/**
 * `Projection::set_depth_correction` (`projection.cpp:787-807`) with z reversed and remapped, by columns.
 *
 * @canonical Godot's depth correction of a projection
 */
export const depthCorrection = (isFlipped: boolean): number[] => [
  1,
  0,
  0,
  0,
  0,
  isFlipped ? -1 : 1,
  0,
  0,
  0,
  0,
  -0.5,
  0,
  0,
  0,
  0.5,
  1,
];

/**
 * `Projection::set_depth_correction` (`projection.cpp:787-807`) with z reversed and not remapped, by columns.
 *
 * @canonical Godot's Compatibility depth correction of a projection
 */
export const compatibilityDepthCorrection = (isFlipped: boolean): number[] => [
  1,
  0,
  0,
  0,
  0,
  isFlipped ? -1 : 1,
  0,
  0,
  0,
  0,
  -1,
  0,
  0,
  0,
  0,
  1,
];

/** The four rows of the Gauss-Jordan elimination, each the row of `m` and then the identity's. */
function augmentedRows(m: Matrix): Matrix[] {
  return [0, 1, 2, 3].map((row) => [
    ...[0, 1, 2, 3].map((column) => m[column * 4 + row]!),
    ...[0, 1, 2, 3].map((column) => (column === row ? 1 : 0)),
  ]);
}

/** `r[i] -= factor * from[i]` over `columns` of a row. */
function subtractScaled(row: Matrix, factor: number, from: Matrix, columns: readonly number[]): void {
  for (const column of columns) row[column] = f(row[column]! - f(factor * from[column]!));
}

// projection.cpp:640: each pivot pulls the larger magnitude up, starting from the bottom row.
function pivot(rows: Matrix[], column: number): void {
  for (let below = 3; below > column; below--) {
    if (Math.abs(rows[below]![column]!) > Math.abs(rows[below - 1]![column]!)) {
      [rows[below], rows[below - 1]] = [rows[below - 1]!, rows[below]!];
    }
  }
}

const RIGHT = [4, 5, 6, 7];

// projection.cpp:653: the first two eliminations skip a right-hand column whose pivot row holds zero.
function eliminate(rows: Matrix[], column: number): void {
  const top = rows[column]!;
  const right = column === 2 ? RIGHT : RIGHT.filter((next) => top[next] !== 0);
  const columns = [...[1, 2, 3].filter((next) => next > column), ...right];
  for (const row of rows.slice(column + 1)) subtractScaled(row, f(row[column]! / top[column]!), top, columns);
}

/** `r[i] -= lower[i] * r[column]` over the right half. */
function takeOut(row: Matrix, lower: Matrix, column: number): void {
  const factor = row[column]!;
  for (const right of RIGHT) row[right] = f(row[right]! - f(lower[right]! * factor));
}

/** `r[i] = s * (r[i] - lower[i] * r[column])` over the right half, with `s` the pivot's reciprocal. */
function solve(row: Matrix, lower: Matrix, column: number): void {
  const factor = row[column]!;
  const reciprocal = f(1 / row[column - 1]!);
  for (const right of RIGHT) row[right] = f(reciprocal * f(row[right]! - f(lower[right]! * factor)));
}

// projection.cpp:713
function backSubstitute([r0, r1, r2, r3]: Matrix[]): void {
  const reciprocal = f(1 / r3![3]!);
  for (const right of RIGHT) r3![right] = f(r3![right]! * reciprocal);
  solve(r2!, r3!, 3);
  takeOut(r1!, r3!, 3);
  takeOut(r0!, r3!, 3);
  solve(r1!, r2!, 2);
  takeOut(r0!, r2!, 2);
  solve(r0!, r1!, 1);
}

// projection.cpp:581: Mesa's `util_invert_mat4x4`. `ERR_FAIL_COND` on a zero pivot keeps `m`.
export function inverse(m: Matrix): Matrix {
  const rows = augmentedRows(m);
  for (const column of [0, 1, 2]) {
    pivot(rows, column);
    if (rows[column]![column] === 0) return m;
    eliminate(rows, column);
  }
  if (rows[3]![3] === 0) return m;
  backSubstitute(rows);
  return [0, 1, 2, 3].flatMap((column) => rows.map((row) => row[4 + column]!));
}

export function frustum(
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number
): Matrix {
  if (right <= left || top <= bottom || far <= near) return [...IDENTITY];
  const width = f(right - left);
  const height = f(top - bottom);
  const depth = f(far - near);
  const x = f(f(2 * near) / width);
  const y = f(f(2 * near) / height);
  const a = f(f(right + left) / width);
  const b = f(f(top + bottom) / height);
  const c = f(-f(far + near) / depth);
  const d = f(f(f(-2 * far) * near) / depth);
  return [x, 0, 0, 0, 0, y, 0, 0, a, b, c, -1, 0, 0, d, 0];
}

export function orthogonal(
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number
): Matrix {
  const m = [...IDENTITY];
  m[0] = f(2 / f(right - left));
  m[12] = f(-f(f(right + left) / f(right - left)));
  m[5] = f(2 / f(top - bottom));
  m[13] = f(-f(f(top + bottom) / f(top - bottom)));
  m[10] = f(-2 / f(far - near));
  m[14] = f(-f(f(far + near) / f(far - near)));
  m[15] = 1;
  return m;
}

export const flippedFovy = (fovy: number, aspect: number, isFlipped: boolean) =>
  isFlipped ? getFovy(fovy, 1 / aspect) : fovy;

// projection.cpp:251
export function perspective(
  fovyDegrees: number,
  aspect: number,
  near: number,
  far: number,
  isFlipped: boolean
): Matrix {
  const radians = f(degToRad(flippedFovy(fovyDegrees, aspect, isFlipped) / 2));
  const deltaZ = f(far - near);
  const sine = sinf(radians);
  if (deltaZ === 0 || sine === 0 || aspect === 0) return [...IDENTITY];
  const cotangent = f(cosf(radians) / sine);
  return [
    f(cotangent / aspect),
    0,
    0,
    0,
    0,
    cotangent,
    0,
    0,
    0,
    0,
    f(-f(far + near) / deltaZ),
    -1,
    0,
    0,
    f(f(f(-2 * near) * far) / deltaZ),
    0,
  ];
}

// projection.cpp:356
export function orthogonalForAspect(
  size: number,
  aspect: number,
  near: number,
  far: number,
  isFlipped: boolean
): Matrix {
  const width = isFlipped ? size : f(size * aspect);
  return orthogonal(
    f(-width / 2),
    f(width / 2),
    f(f(-width / aspect) / 2),
    f(f(width / aspect) / 2),
    near,
    far
  );
}

// projection.cpp:396
export function frustumForAspect(
  size: number,
  aspect: number,
  offset: Vector2,
  near: number,
  far: number,
  isFlipped: boolean
): Matrix {
  const width = isFlipped ? size : f(size * aspect);
  return frustum(
    f(f(-width / 2) + offset.x),
    f(f(width / 2) + offset.x),
    f(f(f(-width / aspect) / 2) + offset.y),
    f(f(f(width / aspect) / 2) + offset.y),
    near,
    far
  );
}

/** `Projection::operator*` (`projection.h:172`): `a * b`, each sum in float. */
export function multiply(a: Matrix, b: Matrix): Matrix {
  return [0, 1, 2, 3].flatMap((column) =>
    [0, 1, 2, 3].map((row) =>
      [0, 1, 2, 3].reduce((sum, k) => f(sum + f(a[k * 4 + row]! * b[column * 4 + k]!)), 0)
    )
  );
}
