import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { initialValue } from './initialValue.js';

describe('initialValue', () => {
  it('starts a vector at zero, as the three vector of its size', () => {
    expect(initialValue('vec3')).toEqual(new THREE.Vector3());
  });

  it('starts a bool at false', () => {
    expect(initialValue('bool')).toBe(false);
  });

  it('refuses a matrix that is not square', () => {
    expect(() => initialValue('mat2x3')).toThrow(
      'expected a square matrix uniform of 2 to 4 columns, got mat2x3'
    );
  });
});
