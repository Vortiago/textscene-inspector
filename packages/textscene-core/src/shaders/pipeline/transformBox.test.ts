import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { transformBox } from './transformBox.js';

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
