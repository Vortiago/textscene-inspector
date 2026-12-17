import { describe, expect, it } from 'vitest';
import { construction } from './constructors.js';
import type { Frame } from './frame.js';
import type { Value } from './lanes.js';
import type { Evaluate } from './places.js';

/** The parts of a constructor ignore the frame, so one with nothing in it stands for any. */
const NO_FRAME = {} as Frame;

const parts = (...values: Value[]): Evaluate[] => values.map((value) => () => value);

/** `type` built from `values`, each of the type in `operandTypes`. */
const built = (type: string, operandTypes: string[], ...values: Value[]) =>
  construction(type, operandTypes, parts(...values))(NO_FRAME);

describe('construction', () => {
  describe('from one scalar for each lane', () => {
    it('gives the part itself for a scalar', () => {
      const [part] = parts(3);
      expect(construction('float', ['float'], [part!])).toBe(part);
    });

    it.each([
      ['vec2', ['float', 'float'], [1, 2]],
      ['ivec3', ['int', 'int', 'int'], [1, 2, 3]],
      ['uvec4', ['uint', 'uint', 'uint', 'uint'], [1, 2, 3, 4]],
      ['mat2x3', ['float', 'float', 'float', 'float', 'float', 'float'], [1, 2, 3, 4, 5, 6]],
    ])('gives the lanes of a %s in order', (type, operandTypes, lanes) => {
      expect(built(type, operandTypes, ...lanes)).toEqual(lanes);
    });

    it('runs each part once, in order', () => {
      const order: number[] = [];
      const part =
        (value: number): Evaluate =>
        () => {
          order.push(value);
          return value;
        };
      construction('vec3', ['float', 'float', 'float'], [part(1), part(2), part(3)])(NO_FRAME);
      expect(order).toEqual([1, 2, 3]);
    });
  });

  describe('from a vector or a scalar of another size', () => {
    it('fills every lane with one scalar', () => {
      expect(built('vec3', ['float'], 2)).toEqual([2, 2, 2]);
    });

    it('drops the lanes past the target', () => {
      expect(built('vec2', ['vec3'], [1, 2, 3])).toEqual([1, 2]);
    });

    it('joins the lanes of vectors and scalars', () => {
      expect(built('vec4', ['vec2', 'float', 'float'], [1, 2], 3, 4)).toEqual([1, 2, 3, 4]);
    });

    it('builds a matrix from its column vectors', () => {
      expect(built('mat2', ['vec2', 'vec2'], [1, 2], [3, 4])).toEqual([1, 2, 3, 4]);
    });
  });

  describe('converting the scalar type', () => {
    it('truncates a float toward zero for an int', () => {
      expect(built('ivec2', ['vec2'], [1.9, -1.9])).toEqual([1, -1]);
    });

    it('saturates a negative float at zero for a uint', () => {
      expect(built('uint', ['float'], -1.5)).toBe(0);
    });

    it('turns an int into the float it names', () => {
      expect(built('vec2', ['ivec2'], [3, -4])).toEqual([3, -4]);
    });

    it('holds a bool true for any lane that is not zero', () => {
      expect(built('bvec2', ['vec2'], [0, 2])).toEqual([false, true]);
    });

    it('turns a bool into 0 or 1', () => {
      expect(built('uvec2', ['bvec2'], [true, false])).toEqual([1, 0]);
    });

    it('rounds a float lane to the nearest half for a float16 vector', () => {
      expect(built('f16vec2', ['vec2'], [0.1, 1])).toEqual([0.0999755859375, 1]);
    });
  });

  describe('a matrix', () => {
    it('puts one scalar on the diagonal and zeroes the rest', () => {
      expect(built('mat2', ['float'], 2)).toEqual([2, 0, 0, 2]);
    });

    it('puts one scalar on the diagonal of a matrix that is not square', () => {
      expect(built('mat2x3', ['float'], 2)).toEqual([2, 0, 0, 0, 2, 0]);
    });

    it('keeps the upper left of a larger matrix', () => {
      expect(built('mat2', ['mat3'], [1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([1, 2, 4, 5]);
    });

    it('takes the identity for the lanes a smaller matrix lacks', () => {
      expect(built('mat3', ['mat2'], [1, 2, 3, 4])).toEqual([1, 2, 0, 3, 4, 0, 0, 0, 1]);
    });
  });

  it('refuses a type that is no value type, naming it', () => {
    expect(() => construction('sampler2D', ['float'], parts(1))).toThrow(
      'expected a value type, got sampler2D'
    );
  });

  it('refuses an operand type that is no value type, naming it', () => {
    expect(() => construction('vec2', ['sampler2D'], parts(1))(NO_FRAME)).toThrow(
      'expected a value type, got sampler2D'
    );
  });
});
