import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fitSurfaceBox, writeSurfaceBox } from './surfaceBox.js';

describe('fitSurfaceBox', () => {
  it('retains the extent of a primitive with volume', () => {
    const box = new THREE.Box3(new THREE.Vector3(-3, -2, 5), new THREE.Vector3(-2, 0, 6));
    const original = box.clone();
    expect(fitSurfaceBox(box)).toBe(true);
    expect(box).toEqual(original);
  });

  it('leaves a surface without vertices empty', () => {
    const box = new THREE.Box3();
    expect(fitSurfaceBox(box)).toBe(false);
    expect(box.isEmpty()).toBe(true);
  });

  it('grows only the thin sides from their lower endpoints', () => {
    const box = new THREE.Box3(new THREE.Vector3(-3, 2, -7), new THREE.Vector3(-2.999999, 4, -7));
    expect(fitSurfaceBox(box)).toBe(true);
    expect(box.min.toArray()).toEqual([-3, 2, -7]);
    expect(box.max.toArray()).toEqual([-2.99999, 4, -6.99999]);
  });
});

describe('writeSurfaceBox', () => {
  it('writes the box of the vertices', () => {
    const box = new THREE.Box3();
    expect(writeSurfaceBox(new THREE.BoxGeometry(2, 4, 6), box)).toBe(true);
    expect(box).toEqual(new THREE.Box3(new THREE.Vector3(-1, -2, -3), new THREE.Vector3(1, 2, 3)));
  });

  it('gives a flat surface a thickness and leaves the box of the geometry as it is (edge case)', () => {
    const plane = new THREE.PlaneGeometry(2, 2);
    const box = new THREE.Box3();
    writeSurfaceBox(plane, box);
    expect([box.max.z, plane.boundingBox!.max.z]).toEqual([0.00001, 0]);
  });

  it.each([
    ['no vertices yet', new THREE.BufferGeometry()],
    ['zero vertices', new THREE.BufferGeometry().setFromPoints([])],
  ])('writes no box of a geometry with %s (edge case)', (_, geometry) => {
    expect(writeSurfaceBox(geometry, new THREE.Box3())).toBe(false);
  });
});
