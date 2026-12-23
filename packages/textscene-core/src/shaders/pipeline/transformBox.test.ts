import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { transformBox, transformStoredBox } from './transformBox.js';

describe('transformBox', () => {
  const solid = new THREE.Box3(new THREE.Vector3(-1, 2, -12), new THREE.Vector3(4, 7, -2));
  const flat = new THREE.Box3(new THREE.Vector3(-1, 2, -4), new THREE.Vector3(4, 2, -2));
  const matrices = [
    new THREE.Matrix4().makeTranslation(30000, -53000.2, 42),
    new THREE.Matrix4().makeScale(-3, 0, 0.4),
    new THREE.Matrix4().makeShear(0.3, -0.7, 1.6, -1.2, 0.5, 0.2),
    new THREE.PerspectiveCamera().projectionMatrix,
  ];

  it.each(matrices.map((matrix, index) => ({ matrix, index })))(
    'matches all eight corners for matrix $index',
    ({ matrix }) => {
      for (const source of [solid, flat, new THREE.Box3()]) {
        const box = source.clone();
        expect(transformBox(box, matrix)).toBe(box);
        expect(box.equals(source.clone().applyMatrix4(matrix))).toBe(true);
      }
    }
  );

  it('matches three exactly as rotation and nonuniform scale move the box across a plane', () => {
    const matrix = new THREE.Matrix4();
    const box = new THREE.Box3();
    for (let i = 0; i < 120; i++) {
      matrix.makeRotationFromEuler(new THREE.Euler(i * 0.16, -i * 0.26, i * 0.07));
      matrix.scale(new THREE.Vector3(-i / 17, 2.89, 4.61)).setPosition(i / 11, -1.5, -200.01);
      const reference = solid.clone().applyMatrix4(matrix);
      expect(transformBox(box.copy(solid), matrix).equals(reference)).toBe(true);
    }
  });
});

describe('transformStoredBox', () => {
  /** The box of a 4.4 by 1 by 4.4 mesh under `matrix`, moved to (2.3, 0.1, -4.7). */
  function stored(matrix: THREE.Matrix4): number[][] {
    const box = new THREE.Box3(new THREE.Vector3(-2.2, -0.5, -2.2), new THREE.Vector3(2.2, 0.5, 2.2));
    expect(transformStoredBox(box, matrix.setPosition(2.3, 0.1, -4.7))).toBe(box);
    return [box.min.toArray(), box.max.toArray()];
  }

  const inFloats = (corners: number[][]) => corners.map((corner) => corner.map(Math.fround));

  it('rounds each product and each sum to 32 bits, as the C of transform_3d.h does', () => {
    expect(stored(new THREE.Matrix4().makeScale(7.3, 1, 1.1))).toEqual(
      inFloats([
        [-13.7600012, -0.400000006, -7.11999989],
        [18.3600006, 0.600000024, -2.27999973],
      ])
    );
  });

  it('picks the least and the greatest corner of a turned box', () => {
    const turned = new THREE.Matrix4().set(0.866025, 0, 0.5, 0, 0, 1, 0, 0, -0.5, 0, 0.866025, 0, 0, 0, 0, 1);
    expect(stored(turned)).toEqual(
      inFloats([
        [-0.705255032, -0.400000006, -7.70525455],
        [5.30525494, 0.600000024, -1.69474494],
      ])
    );
  });

  it('keeps an empty box empty (edge case)', () => {
    expect(transformStoredBox(new THREE.Box3(), new THREE.Matrix4()).isEmpty()).toBe(true);
  });
});
