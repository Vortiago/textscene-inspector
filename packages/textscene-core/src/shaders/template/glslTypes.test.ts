import { describe, expect, it } from 'vitest';
import {
  commonScalar,
  convertsImplicitly,
  glslShapeOf,
  isIntegerScalar,
  isMatrixShape,
  isSameType,
  isScalarShape,
  isSixteenBit,
  laneCountOf,
  shapeName,
  type GlslScalar,
} from './glslTypes.js';

describe('the 16-bit integer types', () => {
  it('names a scalar and each vector as glslang does', () => {
    expect(shapeName({ scalar: 'int16', columns: 1, rows: 1 })).toBe('int16_t');
    expect(shapeName({ scalar: 'uint16', columns: 1, rows: 3 })).toBe('u16vec3');
    expect(glslShapeOf('i16vec4')).toEqual({ scalar: 'int16', columns: 1, rows: 4 });
    expect(glslShapeOf('i16mat2')).toBeUndefined();
  });

  it('converts a 16-bit integer implicitly upward only', () => {
    expect(convertsImplicitly('int16_t', 'int')).toBe(true);
    expect(convertsImplicitly('u16vec2', 'uvec2')).toBe(true);
    expect(convertsImplicitly('uint16_t', 'float16_t')).toBe(true);
    expect(convertsImplicitly('int16_t', 'uint16_t')).toBe(true);
    expect(convertsImplicitly('uint16_t', 'int16_t')).toBe(false);
    expect(convertsImplicitly('int', 'int16_t')).toBe(false);
  });

  it('meets an int and a 16-bit integer at the wider kind', () => {
    expect(commonScalar('int16', 'int')).toBe('int');
    expect(commonScalar('int16', 'uint16')).toBe('uint16');
    expect(commonScalar('uint16', 'float')).toBe('float');
  });
});

const shapeOf = (type: string) => {
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type, got ${type}`);
  return shape;
};

describe('laneCountOf', () => {
  it('counts one lane for a scalar', () => {
    expect(laneCountOf(shapeOf('float'))).toBe(1);
  });

  it('counts the components of a vector', () => {
    expect(laneCountOf(shapeOf('uvec3'))).toBe(3);
  });

  it('counts the columns of a matrix one after the other', () => {
    expect(laneCountOf(shapeOf('mat3x4'))).toBe(12);
  });
});

describe('isScalarShape', () => {
  it('holds for a scalar', () => {
    expect(isScalarShape(shapeOf('int'))).toBe(true);
  });

  it('does not hold for a vector', () => {
    expect(isScalarShape(shapeOf('vec2'))).toBe(false);
  });

  it('does not hold for a matrix', () => {
    expect(isScalarShape(shapeOf('mat2'))).toBe(false);
  });
});

describe('isMatrixShape', () => {
  it('holds for a matrix', () => {
    expect(isMatrixShape(shapeOf('mat4x3'))).toBe(true);
  });

  it('does not hold for a vector', () => {
    expect(isMatrixShape(shapeOf('vec4'))).toBe(false);
  });

  it('does not hold for a scalar', () => {
    expect(isMatrixShape(shapeOf('float'))).toBe(false);
  });
});

describe('isIntegerScalar', () => {
  it.each<GlslScalar>(['int', 'uint', 'int16', 'uint16'])('holds for %s', (scalar) => {
    expect(isIntegerScalar(scalar)).toBe(true);
  });

  it.each<GlslScalar>(['bool', 'float', 'float16'])('does not hold for %s', (scalar) => {
    expect(isIntegerScalar(scalar)).toBe(false);
  });
});

describe('isSixteenBit', () => {
  it.each<GlslScalar>(['float16', 'int16', 'uint16'])('holds for %s', (scalar) => {
    expect(isSixteenBit(scalar)).toBe(true);
  });

  it.each<GlslScalar>(['bool', 'int', 'uint', 'float'])('does not hold for %s', (scalar) => {
    expect(isSixteenBit(scalar)).toBe(false);
  });
});

describe('isSameType', () => {
  it('holds for one type with no array size on both sides', () => {
    expect(isSameType({ type: 'vec4' }, { type: 'vec4' })).toBe(true);
  });

  it('holds for one type with the same array size', () => {
    expect(isSameType({ type: 'vec4', arraySize: 3 }, { type: 'vec4', arraySize: 3 })).toBe(true);
  });

  it('reads a missing array size as a value, which is size zero', () => {
    expect(isSameType({ type: 'vec4' }, { type: 'vec4', arraySize: 0 })).toBe(true);
  });

  it('refuses a different array size', () => {
    expect(isSameType({ type: 'vec4', arraySize: 3 }, { type: 'vec4', arraySize: 4 })).toBe(false);
  });

  it('refuses an array against a value', () => {
    expect(isSameType({ type: 'vec4', arraySize: 1 }, { type: 'vec4' })).toBe(false);
  });

  it('refuses a different element type', () => {
    expect(isSameType({ type: 'vec4' }, { type: 'vec3' })).toBe(false);
  });
});
