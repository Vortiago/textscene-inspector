import { describe, expect, it } from 'vitest';
import { atomicOperationOf } from './glslBuiltIns.js';

describe('atomicOperationOf', () => {
  it('names the operation and the image form of an atomic', () => {
    expect(atomicOperationOf('atomicAdd')).toEqual({ isImage: false, operation: 'Add' });
    expect(atomicOperationOf('imageAtomicCompSwap')).toEqual({ isImage: true, operation: 'CompSwap' });
  });

  it('gives nothing for any other function', () => {
    expect(atomicOperationOf('imageLoad')).toBeUndefined();
  });
});
