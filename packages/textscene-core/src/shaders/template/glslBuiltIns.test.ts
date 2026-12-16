import { describe, expect, it } from 'vitest';
import { atomicOperationOf, typesOfLanes } from './glslBuiltIns.js';

describe('atomicOperationOf', () => {
  it('names the operation of a memory atomic', () => {
    expect(atomicOperationOf('atomicAdd')).toEqual({ isImage: false, operation: 'Add' });
  });

  it('names the operation and the image form of an image atomic', () => {
    expect(atomicOperationOf('imageAtomicCompSwap')).toEqual({ isImage: true, operation: 'CompSwap' });
  });

  it('gives nothing for any other function', () => {
    expect(atomicOperationOf('imageLoad')).toBeUndefined();
  });

  it('gives nothing for an atomic with no known operation', () => {
    expect(atomicOperationOf('atomicNegate')).toBeUndefined();
  });

  it('gives nothing for an empty name', () => {
    expect(atomicOperationOf('')).toBeUndefined();
  });
});

describe('typesOfLanes', () => {
  it('lists the scalar and then the vectors of two to four lanes', () => {
    expect(typesOfLanes('int16_t', 'i16vec')).toEqual(['int16_t', 'i16vec2', 'i16vec3', 'i16vec4']);
  });

  it('keeps the scalar name apart from the vector prefix', () => {
    expect(typesOfLanes('bool', 'bvec')[0]).toBe('bool');
  });
});
