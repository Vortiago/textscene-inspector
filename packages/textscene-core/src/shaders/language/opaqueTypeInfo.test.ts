import { describe, expect, it } from 'vitest';
import { opaqueTypeInfo } from './types.js';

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
