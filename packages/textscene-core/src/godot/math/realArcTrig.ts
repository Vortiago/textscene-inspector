/** Arm optimized-routines v21.02, math/sincosf.h and sincosf_data.c. Copyright (c) 2018-2019, Arm Limited. MIT. */
import { storedReal as f } from './real.js';

/** The native float sine and cosine of a turn from acos, between zero and pi (basis.cpp:418-420). */
export function realArcTrig(angle: number): { sine: number; cosine: number } {
  const quadrant = Math.round(angle / (Math.PI / 2));
  const x = angle - quadrant * (Math.PI / 2);
  const x2 = x * x;
  const x3 = x * x2;
  const x4 = x2 * x2;
  // A single bit after float rounding can select the next reversal axis.
  const sine = f(
    x - x3 * 0.16666654943701084 + x3 * x2 * (0.008332178146138854 - x2 * 0.00019517298981385725)
  );
  const cosine = f(
    1 -
      x2 * 0.49999999725108224 +
      x4 * 0.041666623324344516 +
      x4 * x2 * (-0.001388676379437604 + x2 * 0.000024390450703564542)
  );
  if (quadrant === 1) return { sine: cosine, cosine: -sine };
  if (quadrant === 2) return { sine: -sine, cosine: -cosine };
  return { sine, cosine };
}
