import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { setShapeTangents, shapeTangentsOf } from './shapeTangents';

const shape = () => new THREE.BufferAttribute(new Float32Array(3), 3);

describe('shapeTangentsOf', () => {
  it('reads the tangents set on the surface', () => {
    const geometry = new THREE.BufferGeometry();
    const tangents = [shape(), shape()];
    setShapeTangents(geometry, tangents);

    expect(shapeTangentsOf(geometry)).toBe(tangents);
  });

  it('reads none from a surface whose shapes keep its tangents', () => {
    expect(shapeTangentsOf(new THREE.BufferGeometry())).toBeUndefined();
  });

  it('keeps them on a clone, as three copies every shape attribute (edge case)', () => {
    const geometry = new THREE.BufferGeometry();
    setShapeTangents(geometry, [shape()]);

    expect(shapeTangentsOf(geometry.clone())).toHaveLength(1);
  });
});
