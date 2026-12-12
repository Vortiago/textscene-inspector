import { describe, expect, it } from 'vitest';
import { depthCorrection, getFovy, inverse, multiply, perspective } from './projection.js';

const real = (values: number[]) => values.map(Math.fround);

describe('getFovy', () => {
  it('narrows a horizontal fov by the reciprocal of a wide aspect', () => {
    expect(getFovy(90, 9 / 16)).toBeCloseTo(58.7155, 3);
  });

  it('rounds as Projection::get_fovy does: float operands, double steps, a float answer', () => {
    expect(getFovy(31, 1 / (16 / 9))).toBe(17.732797622680664);
  });

  it('returns the same fov for an aspect of 1 (edge case)', () => {
    expect(getFovy(60, 1)).toBeCloseTo(60, 10);
  });
});

// Each expected value is Godot 4.6.3's real_t answer, printed by GDScript.
describe('the depth-corrected projection Godot stores for its shaders (render_scene_data_rd.cpp:85-89)', () => {
  const corrected = multiply(depthCorrection(true), perspective(75, Math.fround(16 / 9), 0.05, 4000, false));

  it('multiplies in real_t, so z keeps the last bits that double drops', () => {
    expect(corrected).toEqual(
      real([0.73306423, 0, 0, 0, 0, -1.3032253, 0, 0, 0, 0, 1.2516975e-5, -1, 0, 0, 0.050000627, 0])
    );
  });

  it('inverts as Projection::inverse does', () => {
    // `+ 0` drops the sign of a zero, which GDScript does not print.
    expect(inverse(corrected).map((value) => value + 0)).toEqual(
      real([1.3641369, 0, 0, 0, 0, -0.7673271, 0, 0, 0, 0, 0, 19.99975, 0, 0, -1, 0.0002503364])
    );
  });
});
