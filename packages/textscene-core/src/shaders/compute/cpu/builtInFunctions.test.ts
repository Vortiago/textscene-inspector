import { describe, expect, it } from 'vitest';
import { builtIn, builtInWithOutputs } from './builtInFunctions.js';
import type { Value } from './lanes.js';

const UINT_MAX = 0xffffffff;

/** The built-in `name` on `argTypes`, as the compiler asks for it: its result type last. */
function callOf(name: string, argTypes: string[], type: string, ...args: Value[]): Value {
  const call = builtIn(name, argTypes, type);
  if (!call) throw new Error(`expected the built-in ${name}`);
  const [a = 0, b = 0, c = 0, d = 0] = args;
  return call(a, b, c, d);
}

/** The built-in `name` with `out` arguments: its result first, then each `out` value. */
function outputsOf(name: string, argTypes: string[], a: Value, b: Value = 0): readonly Value[] {
  const call = builtInWithOutputs(name, argTypes);
  if (!call) throw new Error(`expected the built-in ${name} with outputs`);
  return call(a, b);
}

describe('builtIn', () => {
  describe('a float function', () => {
    it('applies the function to a scalar, rounded to 32 bits', () => {
      expect(callOf('sqrt', ['float'], 'float', 2)).toBe(Math.fround(Math.SQRT2));
    });

    it('applies the function to each lane of a vector', () => {
      expect(callOf('sqrt', ['vec2'], 'vec2', [4, 9])).toEqual([2, 3]);
    });

    it('rounds a value to the nearest even integer on a tie', () => {
      expect(callOf('roundEven', ['float'], 'float', 2.5)).toBe(2);
      expect(callOf('roundEven', ['float'], 'float', 3.5)).toBe(4);
    });

    it('gives the fraction of a negative number as GLSL defines it', () => {
      expect(callOf('fract', ['float'], 'float', -0.25)).toBe(0.75);
    });
  });

  describe('abs and sign', () => {
    it('gives the magnitude of a signed integer', () => {
      expect(callOf('abs', ['int'], 'int', -3)).toBe(3);
    });

    it('leaves an unsigned integer as it is', () => {
      expect(callOf('abs', ['uint'], 'uint', UINT_MAX)).toBe(UINT_MAX);
    });

    it('gives -1, 0 or 1 by the sign of a number', () => {
      expect(callOf('sign', ['float'], 'float', -2)).toBe(-1);
      expect(callOf('sign', ['float'], 'float', 0)).toBe(0);
      expect(callOf('sign', ['float'], 'float', 5)).toBe(1);
    });
  });

  describe('a binary function', () => {
    it('takes the other operand when one is NaN, as llvmpipe does', () => {
      expect(callOf('min', ['float', 'float'], 'float', NaN, 1)).toBe(1);
      expect(callOf('max', ['float', 'float'], 'float', 1, NaN)).toBe(1);
    });

    it('applies a scalar operand to each lane of a vector', () => {
      expect(callOf('max', ['vec3', 'float'], 'vec3', [1, 5, 3], 2)).toEqual([2, 5, 3]);
    });

    it('gives mod the sign of the divisor', () => {
      expect(callOf('mod', ['float', 'float'], 'float', -1, 3)).toBe(2);
      expect(callOf('mod', ['float', 'float'], 'float', 5.5, 2)).toBe(1.5);
    });

    it('steps from 0 to 1 at the edge itself', () => {
      expect(callOf('step', ['float', 'float'], 'float', 1, 0.5)).toBe(0);
      expect(callOf('step', ['float', 'float'], 'float', 1, 1)).toBe(1);
    });

    it('gives atan of two operands as the angle of the point', () => {
      expect(callOf('atan', ['float', 'float'], 'float', 1, 1)).toBe(Math.fround(Math.PI / 4));
    });
  });

  describe('a ternary function', () => {
    it('clamps each lane of a vector between two scalar bounds', () => {
      expect(callOf('clamp', ['vec3', 'float', 'float'], 'vec3', [-1, 0.5, 2], 0, 1)).toEqual([0, 0.5, 1]);
    });

    it('mixes two floats by a float weight', () => {
      expect(callOf('mix', ['float', 'float', 'float'], 'float', 0, 10, 0.25)).toBe(2.5);
    });

    it('selects each lane by a bool when the weight is a bool vector', () => {
      expect(callOf('mix', ['vec2', 'vec2', 'bvec2'], 'vec2', [1, 2], [3, 4], [true, false])).toEqual([3, 2]);
    });

    it('smooths between its edges and holds the value outside them', () => {
      expect(callOf('smoothstep', ['float', 'float', 'float'], 'float', 0, 1, 0.5)).toBe(0.5);
      expect(callOf('smoothstep', ['float', 'float', 'float'], 'float', 0, 1, 2)).toBe(1);
    });
  });

  describe('a relational function', () => {
    it('compares each lane of two vectors', () => {
      expect(callOf('lessThan', ['ivec2', 'ivec2'], 'bvec2', [1, 2], [2, 2])).toEqual([true, false]);
      expect(callOf('greaterThanEqual', ['ivec2', 'ivec2'], 'bvec2', [1, 2], [2, 2])).toEqual([false, true]);
    });
  });

  describe('a geometric function', () => {
    it('gives the dot product of two vectors', () => {
      expect(callOf('dot', ['vec3', 'vec3'], 'float', [1, 2, 3], [4, 5, 6])).toBe(32);
    });

    it('gives the length of a vector', () => {
      expect(callOf('length', ['vec2'], 'float', [3, 4])).toBe(5);
    });

    it('gives the distance between two points', () => {
      expect(callOf('distance', ['vec2', 'vec2'], 'float', [1, 1], [4, 5])).toBe(5);
    });

    it('scales a vector to the length 1', () => {
      expect(callOf('normalize', ['vec2'], 'vec2', [0, 3])).toEqual([0, 1]);
    });

    it('gives the cross product of two vectors', () => {
      expect(callOf('cross', ['vec3', 'vec3'], 'vec3', [1, 0, 0], [0, 1, 0])).toEqual([0, 0, 1]);
    });

    it('reflects an incident vector about a normal', () => {
      expect(callOf('reflect', ['vec2', 'vec2'], 'vec2', [1, -1], [0, 1])).toEqual([1, 1]);
    });

    it('refracts to zero past the critical angle', () => {
      expect(callOf('refract', ['vec2', 'vec2', 'float'], 'vec2', [1, 0], [0, 1], 2)).toEqual([0, 0]);
    });

    it('flips the normal when the reference points along the incident vector', () => {
      const faceforward = (reference: Value) =>
        callOf('faceforward', ['vec2', 'vec2', 'vec2'], 'vec2', [1, 2], [0, 1], reference);
      expect(faceforward([0, -1])).toEqual([1, 2]);
      expect(faceforward([0, 1])).toEqual([-1, -2]);
    });
  });

  describe('a boolean function', () => {
    it('holds any true lane for any, and every lane for all', () => {
      expect(callOf('any', ['bvec2'], 'bool', [false, true])).toBe(true);
      expect(callOf('all', ['bvec2'], 'bool', [false, true])).toBe(false);
    });

    it('holds all of no lanes true and any of no lanes false', () => {
      expect(callOf('all', ['bvec2'], 'bool', [])).toBe(true);
      expect(callOf('any', ['bvec2'], 'bool', [])).toBe(false);
    });

    it('inverts each lane for not', () => {
      expect(callOf('not', ['bvec2'], 'bvec2', [true, false])).toEqual([false, true]);
    });

    it('finds a NaN and an infinity', () => {
      expect(callOf('isnan', ['float'], 'bool', NaN)).toBe(true);
      expect(callOf('isinf', ['float'], 'bool', -Infinity)).toBe(true);
      expect(callOf('isinf', ['float'], 'bool', 1)).toBe(false);
    });
  });

  describe('a bit function', () => {
    it('counts the set bits of a negative int as 32 bits', () => {
      expect(callOf('bitCount', ['int'], 'int', -1)).toBe(32);
      expect(callOf('bitCount', ['uint'], 'int', 0b10110)).toBe(3);
    });

    it('finds the lowest set bit, or -1 for none', () => {
      expect(callOf('findLSB', ['uint'], 'int', 8)).toBe(3);
      expect(callOf('findLSB', ['uint'], 'int', 0)).toBe(-1);
    });

    it('finds the highest set bit, and for a negative int the highest clear bit', () => {
      expect(callOf('findMSB', ['uint'], 'int', 0b1001)).toBe(3);
      expect(callOf('findMSB', ['int'], 'int', -2)).toBe(0);
      expect(callOf('findMSB', ['int'], 'int', -1)).toBe(-1);
      expect(callOf('findMSB', ['uint'], 'int', 0)).toBe(-1);
    });

    it('reverses the bits of a word', () => {
      expect(callOf('bitfieldReverse', ['uint'], 'uint', 1)).toBe(0x80000000);
    });

    it('extracts a field unsigned for a uint and sign-extended for an int', () => {
      const types = ['uint', 'int', 'int'];
      expect(callOf('bitfieldExtract', types, 'uint', 0xf0, 4, 4)).toBe(15);
      expect(callOf('bitfieldExtract', ['int', 'int', 'int'], 'int', 0xf0, 4, 4)).toBe(-1);
    });

    it('extracts nothing for a field of no bits', () => {
      expect(callOf('bitfieldExtract', ['uint', 'int', 'int'], 'uint', 0xff, 0, 0)).toBe(0);
    });

    it('inserts a field into a word, keeping the other bits', () => {
      const types = ['uint', 'uint', 'int', 'int'];
      expect(callOf('bitfieldInsert', types, 'uint', 0xffff, 0, 4, 4)).toBe(0xff0f);
      expect(callOf('bitfieldInsert', types, 'uint', 0xffff, 0xa, 4, 4)).toBe(0xffaf);
    });

    it('keeps the base whole when it inserts no bits', () => {
      expect(callOf('bitfieldInsert', ['uint', 'uint', 'int', 'int'], 'uint', 7, 0xff, 2, 0)).toBe(7);
    });

    it('reads the bits of a float as a uint, and back', () => {
      const ONE_BITS = 0x3f800000;
      expect(callOf('floatBitsToUint', ['float'], 'uint', 1)).toBe(ONE_BITS);
      expect(callOf('uintBitsToFloat', ['uint'], 'float', ONE_BITS)).toBe(1);
    });
  });

  describe('a pack function', () => {
    it('packs four unorm bytes, the first in the low byte', () => {
      expect(callOf('packUnorm4x8', ['vec4'], 'uint', [1, 0, 0, 1])).toBe(0xff0000ff);
    });

    it('clamps a value outside [0, 1] when it packs unorm', () => {
      expect(callOf('packUnorm4x8', ['vec4'], 'uint', [2, -1, 0, 0])).toBe(0xff);
    });

    it('unpacks four unorm bytes', () => {
      expect(callOf('unpackUnorm4x8', ['uint'], 'vec4', 0xff0000ff)).toEqual([1, 0, 0, 1]);
    });

    it('packs two halves, the first in the low word', () => {
      expect(callOf('packHalf2x16', ['vec2'], 'uint', [1, -2])).toBe(0xc0003c00);
    });

    it('unpacks the signed lanes of a word', () => {
      expect(callOf('unpackInt2x16', ['int'], 'ivec2', 0xffff0001)).toEqual([1, -1]);
    });
  });

  describe('a matrix function', () => {
    it('multiplies two matrices lane by lane for matrixCompMult', () => {
      expect(callOf('matrixCompMult', ['mat2', 'mat2'], 'mat2', [1, 2, 3, 4], [2, 2, 2, 2])).toEqual([
        2, 4, 6, 8,
      ]);
    });

    it('gives the determinant of a 2 by 2 and of a 3 by 3 matrix', () => {
      expect(callOf('determinant', ['mat2'], 'float', [1, 2, 3, 4])).toBe(-2);
      expect(callOf('determinant', ['mat3'], 'float', [2, 0, 0, 0, 3, 0, 0, 0, 4])).toBe(24);
    });

    it('gives the determinant of a 4 by 4 matrix', () => {
      const scaling = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2];
      expect(callOf('determinant', ['mat4'], 'float', scaling)).toBe(16);
    });

    it('inverts a matrix column by column', () => {
      expect(callOf('inverse', ['mat2'], 'mat2', [1, 2, 3, 4])).toEqual([-2, 1, 1.5, -0.5]);
    });

    it('transposes a matrix by its result type', () => {
      expect(callOf('transpose', ['mat2'], 'mat2', [1, 2, 3, 4])).toEqual([1, 3, 2, 4]);
      expect(callOf('transpose', ['mat2x3'], 'mat3x2', [1, 2, 3, 4, 5, 6])).toEqual([1, 4, 2, 5, 3, 6]);
    });

    it('gives the column vector times the row vector for outerProduct', () => {
      expect(callOf('outerProduct', ['vec2', 'vec2'], 'mat2', [1, 2], [3, 4])).toEqual([3, 6, 4, 8]);
    });
  });

  describe('a call this port does not run', () => {
    it('gives nothing', () => {
      expect(builtIn('texture', ['float'], 'float')).toBeUndefined();
    });

    it('refuses an argument that is no value type, naming it', () => {
      expect(() => builtIn('sin', ['sampler2D'], 'float')).toThrow('expected a value type, got sampler2D');
    });
  });
});

describe('builtInWithOutputs', () => {
  it('gives nothing for a built-in without out arguments, or an inherited property name', () => {
    expect(builtInWithOutputs('sin', ['float'])).toBeUndefined();
    expect(builtInWithOutputs('toString', ['float'])).toBeUndefined();
  });

  it('refuses an argument that is no value type, naming it', () => {
    expect(() => builtInWithOutputs('modf', ['sampler2D'])).toThrow('expected a value type, got sampler2D');
  });

  it('splits modf into its fraction and whole part, both of the number sign', () => {
    expect(outputsOf('modf', ['float'], 2.75)).toEqual([0.75, 2]);
    expect(outputsOf('modf', ['float'], -2.75)).toEqual([-0.75, -2]);
  });

  it('splits modf lane by lane for a vector', () => {
    expect(outputsOf('modf', ['vec2'], [1.5, 2.25])).toEqual([
      [0.5, 0.25],
      [1, 2],
    ]);
  });

  it('splits frexp into a fraction in [0.5, 1) and an exponent', () => {
    expect(outputsOf('frexp', ['float'], 8)).toEqual([0.5, 4]);
    expect(outputsOf('frexp', ['float'], -0.75)).toEqual([-0.75, 0]);
  });

  it('gives frexp of zero as a zero fraction and exponent', () => {
    expect(outputsOf('frexp', ['float'], 0)).toEqual([0, 0]);
  });

  it('gives the wrapped sum and the carry of uaddCarry', () => {
    expect(outputsOf('uaddCarry', ['uint', 'uint'], UINT_MAX, 1)).toEqual([0, 1]);
    expect(outputsOf('uaddCarry', ['uint', 'uint'], 1, 2)).toEqual([3, 0]);
  });

  it('gives the wrapped difference and the borrow of usubBorrow', () => {
    expect(outputsOf('usubBorrow', ['uint', 'uint'], 0, 1)).toEqual([UINT_MAX, 1]);
    expect(outputsOf('usubBorrow', ['uint', 'uint'], 2, 1)).toEqual([1, 0]);
  });

  it('gives the high and low words of an unsigned product, after the result of a void call', () => {
    expect(outputsOf('umulExtended', ['uint', 'uint'], UINT_MAX, UINT_MAX)).toEqual([0, 0xfffffffe, 1]);
  });

  it('gives the high and low words of a signed product', () => {
    expect(outputsOf('imulExtended', ['int', 'int'], -1, 2)).toEqual([0, -1, -2]);
  });
});
