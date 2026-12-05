import type { BasisComponents } from './basis.js';

const C3 = 0.94617469575;
const C4 = -0.31539156525;
const C5 = 0.54627421529;
const C_SCALE = 1 / 0.91529123286551084;
const C_SCALE_INV = 0.91529123286551084;
const RC2 = 1.5853309190550713 * C_SCALE;
const C4_DIV_C3 = C4 / C3;
const C4_DIV_C3_X2 = (C4 / C3) * 2;
const SCALE_DST2 = C3 * C_SCALE_INV;
const SCALE_DST4 = C5 * C_SCALE_INV;

/** Scratch for one call's source coefficients. */
const src = new Float64Array(9);

/** `Basis::rotate_sh` (basis.cpp:923-1032) on `values` in place. `n` is row-major. */
export function basisRotateSh(n: BasisComponents, values: number[] | Float32Array): void {
  src.set(values.slice(0, 9));
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = n;

  values[0] = src[0]!;
  values[1] = m11 * src[1]! - m12 * src[2]! + m10 * src[3]!;
  values[2] = -m21 * src[1]! + m22 * src[2]! - m20 * src[3]!;
  values[3] = m01 * src[1]! - m02 * src[2]! + m00 * src[3]!;

  const sh = [
    src[7]! + src[8]! + src[8]! - src[5]!,
    src[4]! + RC2 * src[6]! + src[7]! + src[8]!,
    src[4]!,
    -src[7]!,
    -src[5]!,
  ];
  const columns = [
    [m00, m10, m20, C4_DIV_C3],
    [m02, m12, m22, C4_DIV_C3],
    [m00 + m01, m10 + m11, m20 + m21, C4_DIV_C3_X2],
    [m00 + m02, m10 + m12, m20 + m22, C4_DIV_C3_X2],
    [m01 + m02, m11 + m12, m21 + m22, C4_DIV_C3_X2],
  ];
  let d0 = 0;
  let d1 = 0;
  let d2 = 0;
  let d3 = 0;
  let d4 = 0;
  columns.forEach(([rx, ry, rz, offset], index) => {
    const coefficient = sh[index]!;
    const x = coefficient * rx!;
    const y = coefficient * ry!;
    d0 += x * ry!;
    d1 += y * rz!;
    d2 += coefficient * (rz! * rz! + offset!);
    d3 += x * rz!;
    d4 += x * rx! - y * ry!;
  });

  values[4] = d0;
  values[5] = -d1;
  values[6] = d2 * SCALE_DST2;
  values[7] = -d3;
  values[8] = d4 * SCALE_DST4;
}
