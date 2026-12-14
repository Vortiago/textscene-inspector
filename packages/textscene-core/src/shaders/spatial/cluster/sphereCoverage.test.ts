import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SphereColumns } from './sphereCoverage.js';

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
