import { describe, expect, it } from 'vitest';
import { commonScalar, convertsImplicitly, glslShapeOf, shapeName } from './glslTypes.js';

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
