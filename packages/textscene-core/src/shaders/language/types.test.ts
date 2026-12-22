import { describe, expect, it } from 'vitest';
import { isMultisampleType, isOpaqueType, matrixName, opaqueTypeInfo } from './types.js';

describe('matrixName', () => {
  it('names a square matrix by its size', () => {
    expect(matrixName(3, 3)).toBe('mat3');
  });

  it('names another matrix by its columns and rows', () => {
    expect(matrixName(3, 4)).toBe('mat3x4');
    expect(matrixName(4, 2)).toBe('mat4x2');
  });

  it('takes another prefix', () => {
    expect(matrixName(2, 2, 'f16mat')).toBe('f16mat2');
    expect(matrixName(2, 3, 'f16mat')).toBe('f16mat2x3');
  });
});

describe('isOpaqueType', () => {
  it.each(['sampler', 'sampler2D', 'textureCube', 'uimage3D', 'isubpassInput', 'sampler2DArrayShadow'])(
    'recognises the GLSL binding %s',
    (type) => expect(isOpaqueType(type)).toBe(true)
  );

  it.each(['vec4', 'samplerSettings', 'imageData', 'textureInfo'])(
    'leaves the value or struct %s alone',
    (type) => expect(isOpaqueType(type)).toBe(false)
  );
});

describe('opaqueTypeInfo', () => {
  it.each([
    ['image2D', 'image', 2, false, false, 'float'],
    ['uimage2DArray', 'image', 3, true, false, 'uint'],
    ['isampler2DMS', 'sampler', 2, false, true, 'int'],
    ['texture2DMSArray', 'texture', 3, true, true, 'float'],
    ['samplerCube', 'sampler', 2, false, false, 'float'],
    ['sampler1DArray', 'sampler', 2, true, false, 'float'],
    ['sampler3D', 'sampler', 3, false, false, 'float'],
  ])('reads %s', (type, kind, dimensions, isArrayed, isMultisample, scalar) => {
    expect(opaqueTypeInfo(type)).toMatchObject({ kind, dimensions, isArrayed, isMultisample, scalar });
  });

  it.each(['float', 'sampler', 'vec4'])('gives nothing for %s', (type) => {
    expect(opaqueTypeInfo(type)).toBeUndefined();
  });
});

describe('isMultisampleType', () => {
  it.each(['sampler2DMS', 'isampler2DMSArray', 'texture2DMS', 'uimage2DMS'])(
    'reads %s as multisample',
    (type) => {
      expect(isMultisampleType(type)).toBe(true);
    }
  );

  it.each(['sampler2D', 'sampler2DArray', 'vec4', 'sampler'])('reads %s as single sample', (type) => {
    expect(isMultisampleType(type)).toBe(false);
  });
});
