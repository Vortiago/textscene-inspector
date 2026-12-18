import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawnCount, instancesOf } from './drawnSurfaces';

function indexed(count: number): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(30), 3));
  geometry.setIndex(Array.from({ length: count }, (_, at) => at % 10));
  return geometry;
}

describe('drawnCount', () => {
  it('counts the indices in the draw range', () => {
    const geometry = indexed(30);
    geometry.setDrawRange(3, 12);

    expect(drawnCount(geometry, null)).toBe(12);
  });

  it('cuts the range to the group', () => {
    expect(drawnCount(indexed(30), { start: 24, count: 30 })).toBe(6);
  });

  it('counts the vertices of a geometry with no index', () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));

    expect(drawnCount(geometry, null)).toBe(3);
  });
});

describe('instancesOf', () => {
  it("counts an InstancedMesh's instances", () => {
    expect(instancesOf(new THREE.InstancedMesh(indexed(3), undefined, 7), indexed(3))).toBe(7);
  });

  it('counts at most the instances three draws of an instanced geometry', () => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.instanceCount = 9;
    (geometry as unknown as { _maxInstanceCount: number })._maxInstanceCount = 4;

    expect(instancesOf(new THREE.Mesh(geometry), geometry)).toBe(4);
  });

  it('counts one for a plain mesh', () => {
    const geometry = indexed(3);

    expect(instancesOf(new THREE.Mesh(geometry), geometry)).toBe(1);
  });
});
