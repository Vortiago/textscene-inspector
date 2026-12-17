import { describe, expect, it } from 'vitest';
import { returnedValue as resultOf } from './parsedTree.testkit.js';
import { asWritten, GlslangFolding } from './glslangFolding.js';
import { godotConstantDouble } from './godotNumber.js';
import { instruction } from './instructions.js';
import type { Expression, OperatorNode } from './shaderTree.js';
import { shapeOf } from './types.js';
import { RUNTIME_SIZED } from './treeWalk.js';

const bitsOf = (value: number) => new Uint32Array(new Float32Array([value]).buffer)[0];

describe('GlslangFolding', () => {
  /** One over 2^32, as `octmap_roughness_inc.glsl` writes it, which Godot's text of a float shortens. */
  const reciprocalOf2To32 = 'float f() { return 2.3283064365386963e-10; }';

  it("reads a float constant as Godot's text of it", () => {
    expect(new GlslangFolding(godotConstantDouble).lanesOf(resultOf(reciprocalOf2To32))).toEqual([
      2.3283e-10,
    ]);
  });

  it("reads a template's float constant with every digit", () => {
    expect(new GlslangFolding(asWritten).lanesOf(resultOf(reciprocalOf2To32))).toEqual([2 ** -32]);
  });

  it('folds a sum of constants in double precision and leaves the rounding to the emitter', () => {
    const lanes = new GlslangFolding(godotConstantDouble).lanesOf(
      resultOf('float f() { return 58.656 + 74.377; }')
    );
    expect(lanes).toEqual([58.6559982299805 + 74.3769989013672]);
    expect(bitsOf(lanes![0] as number)).toBe(0x43050873);
  });

  it('folds a swizzle of a constant and a scalar operand for every lane', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(
        resultOf('vec2 f() { return vec3(1.0, 2.0, 4.0).zx * 0.5; }')
      )
    ).toEqual([2, 0.5]);
  });

  it('folds a shift as the x86-64 build does, the count modulo 32', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(resultOf('uint f() { return 9u << 85u; }'))
    ).toEqual([0x01200000]);
  });

  it('folds a conversion of a constant in a constructor, as a C++ cast', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(resultOf('uint f() { return uint(-65); }'))
    ).toEqual([4294967231]);
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(resultOf('float f() { return 0.5 + float(true); }'))
    ).toEqual([1.5]);
  });

  it('folds a uint division by zero to the largest uint', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(
        resultOf('uvec2 f() { return uvec2(7u, 8u) / uvec2(0u, 2u); }')
      )
    ).toEqual([0xffffffff, 4]);
  });

  it('folds a matrix times a vector as sums of products', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(
        resultOf('vec2 f() { return mat2(vec2(1.0, 2.0), vec2(3.0, 4.0)) * vec2(1.0, 10.0); }')
      )
    ).toEqual([31, 42]);
  });

  it('folds an equality of matrices to one boolean', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(
        resultOf('bool f() { return mat2(2.0) == mat2(2.0); }')
      )![0]
    ).toBe(true);
  });

  it('folds an equality of equalities as glslang sizes them: by the left operand of each', () => {
    const folding = new GlslangFolding(godotConstantDouble);
    expect(folding.lanesOf(resultOf('bool f() { return (vec2(1.0) == vec2(2.0)) == (1 == 2); }'))![0]).toBe(
      false
    );
    expect(folding.lanesOf(resultOf('bool f() { return (1 == 2) == (3 == 4); }'))).toEqual([true]);
  });

  it('folds a matrix of a smaller matrix, the identity filling the rest', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(resultOf('mat3 f() { return mat3(mat2(2.0)); }'))
    ).toEqual([2, 0, 0, 0, 2, 0, 0, 0, 1]);
  });

  it('folds a matrix of a larger matrix to its upper left lanes', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(
        resultOf('mat2 f() { return mat2(mat3(vec3(1.0, 2.0, 3.0), vec3(4.0, 5.0, 6.0), vec3(7.0))); }')
      )
    ).toEqual([1, 2, 4, 5]);
  });

  it('folds nothing that reads an argument', () => {
    expect(
      new GlslangFolding(godotConstantDouble).lanesOf(resultOf('float f(float a) { return 1.0 + 2.0 + a; }'))
    ).toBeUndefined();
  });

  describe('of a template value', () => {
    const position = { file: '', line: 1, column: 1 };
    const float = (value: number): Expression => ({
      kind: 'constant',
      type: 'float',
      values: [value],
      position,
    });
    const operator = (op: string, type: string, operands: Expression[]): OperatorNode => ({
      kind: 'operator',
      type,
      op,
      row: instruction(op)!,
      operands,
      position,
    });
    const arrayLength = (arraySize: number): Expression => ({
      kind: 'array length',
      type: 'int',
      array: { kind: 'variable', type: 'float', name: 'a', arraySize, position },
      position,
    });
    const folded = (expression: Expression) => new GlslangFolding(asWritten).lanesOf(expression);

    it('gives every non-square matrix a shape', () => {
      expect(shapeOf('mat3x4')).toEqual({ scalar: 'float', lanes: 12, columns: 3, rows: 4 });
    });

    it('folds the length of an array of fixed size', () => {
      expect(folded(arrayLength(4))).toEqual([4]);
    });

    it('leaves the length of an array of no size to the device', () => {
      expect(folded(arrayLength(RUNTIME_SIZED))).toBeUndefined();
    });

    it('folds a column of a non-square matrix as its rows', () => {
      const lanes = Array.from({ length: 12 }, (_, at) => float(at));
      const matrix = operator('OP_CONSTRUCT', 'mat3x4', lanes);
      const index: Expression = { kind: 'constant', type: 'int', values: [1], position };
      expect(folded(operator('OP_INDEX', 'vec4', [matrix, index]))).toEqual([4, 5, 6, 7]);
    });

    it('folds a scalar into the diagonal of a non-square matrix', () => {
      expect(folded(operator('OP_CONSTRUCT', 'mat3x4', [float(2)]))).toEqual([
        2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0,
      ]);
    });

    it('folds a matrix of a non-square matrix, the identity filling the rest', () => {
      const source = operator(
        'OP_CONSTRUCT',
        'mat2x3',
        Array.from({ length: 6 }, (_, at) => float(at + 1))
      );
      expect(folded(operator('OP_CONSTRUCT', 'mat3x2', [source]))).toEqual([1, 2, 4, 5, 0, 0]);
    });

    it('folds a non-square matrix times a vector as sums of products', () => {
      const matrix = operator(
        'OP_CONSTRUCT',
        'mat3x2',
        Array.from({ length: 6 }, (_, at) => float(at + 1))
      );
      const vector = operator('OP_CONSTRUCT', 'vec3', [float(1), float(10), float(100)]);
      expect(folded(operator('OP_MUL', 'vec2', [matrix, vector]))).toEqual([1 + 30 + 500, 2 + 40 + 600]);
    });
  });
});
