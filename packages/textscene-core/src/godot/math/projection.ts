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
 * @perFrame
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

/** The four rows of `inverse`, each 8 long. Written only by {@link augmentedRows}, on every call. */
const scratchRows: Matrix[] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

/**
 * The four rows of the Gauss-Jordan elimination, each the row of `m` and then the identity's.
 * The rows are scratch: the next call overwrites them.
 * @perFrame
 */
function augmentedRows(m: Matrix): Matrix[] {
  for (let row = 0; row < 4; row++) {
    const augmented = scratchRows[row]!;
    for (let column = 0; column < 4; column++) {
      augmented[column] = m[column * 4 + row]!;
      augmented[4 + column] = column === row ? 1 : 0;
    }
  }
  return scratchRows;
}

/**
 * `r[column] -= factor * from[column]` for one column of a row.
 * @perFrame
 */
function subtractScaled(row: Matrix, factor: number, from: Matrix, column: number): void {
  row[column] = f(row[column]! - f(factor * from[column]!));
}

/**
 * projection.cpp:640: each pivot pulls the larger magnitude up, starting from the bottom row.
 * @perFrame
 */
function pivot(rows: Matrix[], column: number): void {
  for (let below = 3; below > column; below--) {
    if (Math.abs(rows[below]![column]!) > Math.abs(rows[below - 1]![column]!)) {
      const lower = rows[below]!;
      rows[below] = rows[below - 1]!;
      rows[below - 1] = lower;
    }
  }
}

/**
 * projection.cpp:653: the first two eliminations skip a right-hand column whose pivot row holds zero.
 * @perFrame
 */
function eliminate(rows: Matrix[], column: number): void {
  const top = rows[column]!;
  for (let below = column + 1; below < 4; below++) {
    const row = rows[below]!;
    const factor = f(row[column]! / top[column]!);
    for (let next = column + 1; next < 4; next++) subtractScaled(row, factor, top, next);
    for (let next = 4; next < 8; next++) {
      if (column === 2 || top[next] !== 0) subtractScaled(row, factor, top, next);
    }
  }
}

/**
 * `r[i] -= lower[i] * r[column]` over the right half.
 * @perFrame
 */
function takeOut(row: Matrix, lower: Matrix, column: number): void {
  const factor = row[column]!;
  for (let right = 4; right < 8; right++) row[right] = f(row[right]! - f(lower[right]! * factor));
}

/**
 * `r[i] = s * (r[i] - lower[i] * r[column])` over the right half, with `s` the pivot's reciprocal.
 * @perFrame
 */
function solve(row: Matrix, lower: Matrix, column: number): void {
  const factor = row[column]!;
  const reciprocal = f(1 / row[column - 1]!);
  for (let right = 4; right < 8; right++)
    row[right] = f(reciprocal * f(row[right]! - f(lower[right]! * factor)));
}

// projection.cpp:713
/** @perFrame */
function backSubstitute(rows: Matrix[]): void {
  const r0 = rows[0]!;
  const r1 = rows[1]!;
  const r2 = rows[2]!;
  const r3 = rows[3]!;
  const reciprocal = f(1 / r3[3]!);
  for (let right = 4; right < 8; right++) r3[right] = f(r3[right]! * reciprocal);
  solve(r2, r3, 3);
  takeOut(r1, r3, 3);
  takeOut(r0, r3, 3);
  solve(r1, r2, 2);
  takeOut(r0, r2, 2);
  solve(r0, r1, 1);
}

// projection.cpp:581: Mesa's `util_invert_mat4x4`. `ERR_FAIL_COND` on a zero pivot keeps `m`.
/** @perFrame */
export function inverse(m: Matrix): Matrix {
  const rows = augmentedRows(m);
  for (let column = 0; column < 3; column++) {
    pivot(rows, column);
    if (rows[column]![column] === 0) return m;
    eliminate(rows, column);
  }
  if (rows[3]![3] === 0) return m;
  backSubstitute(rows);
  const result: Matrix = [];
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) result.push(rows[row]![4 + column]!);
  }
  return result;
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

/**
 * `Projection::operator*` (`projection.h:172`): `a * b`, each sum in float.
 * @perFrame
 */
export function multiply(a: Matrix, b: Matrix): Matrix {
  const product: Matrix = [];
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum = f(sum + f(a[k * 4 + row]! * b[column * 4 + k]!));
      product.push(sum);
    }
  }
  return product;
}
