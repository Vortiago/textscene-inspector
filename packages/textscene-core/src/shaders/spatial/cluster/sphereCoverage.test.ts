import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SphereColumns, SphereCoverage } from './sphereCoverage.js';

function view() {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 100);
  return { camera, width: 127, height: 128, tiles: 4, rows: 4, size: 32 };
}

describe('SphereColumns', () => {
  it('uses the same columns for different camera poses with the same projection', () => {
    const columns = new SphereColumns();
    const first = columns.forView(view());
    const moved = view();
    moved.camera.position.z = -5;
    moved.camera.rotateY(0.2);
    moved.camera.updateMatrixWorld();
    expect(columns.forView(moved)).toBe(first);
  });

  it('reuses its output for lens changes, including resizes within one tile count', () => {
    const columns = new SphereColumns();
    const current = view();
    const stored = columns.forView(current);
    const initial = stored.slice();
    current.camera.setViewOffset(256, 256, 2, 1, 127, 128);
    const shifted = columns.forView(current);
    expect(shifted).toBe(stored);
    expect(shifted).not.toEqual(initial);
    expect(shifted).toEqual(new SphereColumns().forView(current));
    const beforeResize = shifted.slice();
    current.width++;
    const resized = columns.forView(current);
    expect(resized).toBe(stored);
    expect(resized).not.toEqual(beforeResize);
    expect(resized).toEqual(new SphereColumns().forView(current));
  });

  it('rewrites the rows across different strides with the same number of tiles, then grows', () => {
    const columns = new SphereColumns();
    const current = view();
    const stored = columns.forView(current);
    const wide = { ...current, width: 255, height: 63, tiles: 8, rows: 2 };
    expect(columns.forView(wide)).toBe(stored);
    expect(stored).toEqual(new SphereColumns().forView(wide));
    const tall = { ...current, width: 64, height: 241, tiles: 2, rows: 8 };
    expect(columns.forView(tall)).toBe(stored);
    expect(stored).toEqual(new SphereColumns().forView(tall));
    const bigger = { ...current, width: 289, height: 305, tiles: 10, rows: 10 };
    const grown = columns.forView(bigger);
    expect(grown).not.toBe(stored);
    expect(grown).toEqual(new SphereColumns().forView(bigger));
    expect(columns.forView(current)).toEqual(new SphereColumns().forView(current));
  });

  it('uses the widest of the four corner angles after each change of lens', () => {
    const columns = new SphereColumns();
    const current = view();
    const { camera, width, height, size, rows, tiles } = current;
    const axis = new THREE.Vector3();
    const ray = (x: number, y: number) =>
      new THREE.Vector3(((x * size) / width) * 2 - 1, 1 - ((y * size) / height) * 2, -1)
        .applyMatrix4(camera.projectionMatrixInverse)
        .normalize();
    for (const fov of [10, 70, 121, 175]) {
      camera.fov = fov;
      camera.setViewOffset(246, 198, 63, 15, width, height);
      const actual = columns.forView(current);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < tiles; x++) {
          const rays = [ray(x, y), ray(x + 1, y), ray(x, y + 1), ray(x + 1, y + 1)];
          axis.set(0, 0, 0);
          for (const corner of rays) axis.add(corner);
          axis.normalize();
          const at = (y * tiles + x) * 4;
          expect([...actual.subarray(at, at + 4)]).toEqual([
            axis.x,
            axis.y,
            axis.z,
            Math.max(...rays.map((corner) => axis.angleTo(corner))),
          ]);
        }
    }
  });

  it('distinguishes orthographic rectangles from perspective cones even with equal inverse matrices', () => {
    const columns = new SphereColumns();
    const current = view();
    const initial = columns.forView(current).slice();
    const camera = new THREE.OrthographicCamera();
    camera.projectionMatrixInverse.copy(current.camera.projectionMatrixInverse);
    const orthogonal = { ...current, camera };
    expect(columns.forView(orthogonal)).not.toEqual(initial);
    expect(columns.forView(current)).toEqual(initial);
  });
});

describe('orthographic tile rectangles', () => {
  it('keeps a sphere tangent to the corner and rejects a smaller sphere or a missed axis', () => {
    const coverage = new SphereCoverage();
    const orthogonal = { ...view(), camera: new THREE.OrthographicCamera(), tiles: 1, rows: 1 };
    const rectangle = new Float64Array([0, 1, 0, 1]);
    const pose = new THREE.Matrix4();
    const touches = (x: number, y: number, radius: number) =>
      coverage.sphere(pose.makeTranslation(x, y, -10), radius, orthogonal, rectangle)(0, 0);
    expect(touches(-3, -4, 5)).toBe(true);
    expect(touches(-3, -4, 4.999999999999999)).toBe(false);
    expect(touches(0, 6, 5)).toBe(true);
    expect(touches(0, 6.01, 5)).toBe(false);
    expect(touches(3, 2, 5)).toBe(true);
    expect(touches(0.5, 0.5, 0)).toBe(true);
    expect(touches(6.01, 0.5, 5)).toBe(false);
  });
});
